"""The assistant's HTTP surface. It can create runs; it can never apply anything."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.orm import Session

from roomfit.api.routes import UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.db import agent_runs
from roomfit.db.models import AgentRun, ToolCallLog
from roomfit.db.session import get_session

router = APIRouter(prefix="/api/v1")

MAX_REQUEST_CHARS = 1000

ERRORS: dict[int | str, dict[str, Any]] = UNAUTHORIZED | {
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
    429: {"model": ErrorResponse},
}

# What the user is told for each way a run can fail. No technical detail.
FAILURE_MESSAGES = {
    "model_timeout": "The assistant took too long to answer. Nothing changed.",
    "run_timeout": "The assistant ran out of time. Nothing changed.",
    "model_connection": "The assistant service couldn't be reached. Nothing changed.",
    "model_rate_limited": "The assistant service is busy. Try again in a minute.",
    "model_overloaded": "The assistant service is busy. Try again in a minute.",
    "model_server_error": "The assistant service had a problem. Nothing changed.",
    "model_authentication": "The assistant isn't set up correctly on this server.",
    "model_rejected_request": "The assistant isn't set up correctly on this server.",
    "model_bad_response": "The assistant sent an unreadable answer. Nothing changed.",
    "unexpected_response": "The assistant sent an unreadable answer. Nothing changed.",
    "refused": "The assistant declined this request. Nothing changed.",
    "truncated": "The assistant's answer was cut off. Try a simpler request.",
    "context_limit": "This room is too large for one request. Try a simpler one.",
    "call_limit": "The assistant couldn't finish within its step limit. Nothing changed.",
    "tool_limit": "The assistant couldn't finish within its step limit. Nothing changed.",
    "repeated_tool_errors": "The assistant kept making invalid changes, so it was stopped.",
    "quota_monthly": "The assistant has reached this month's spending limit.",
    "quota_daily_cost": "You've reached today's assistant limit. It resets at midnight UTC.",
    "room_changed": "The room changed while the assistant was working. Nothing changed.",
    "proposal_limit": "This room has too many suggestions waiting. Decide on some first.",
    "invalid_proposal": "The assistant's suggestion wasn't valid, so it was discarded.",
    "interrupted": "The run was interrupted. Nothing changed.",
    "internal_error": "Something went wrong. Nothing changed.",
}

RequestText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_REQUEST_CHARS)
]


class AssistantInfo(BaseModel):
    enabled: bool
    model: str | None
    runs_left_today: int
    max_request_chars: int


class StartRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_revision: Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]
    request: RequestText


class RunStep(BaseModel):
    tool: str
    ok: bool


class AssistantRun(BaseModel):
    id: uuid.UUID
    status: str
    failure_code: str | None
    message: str | None
    # Written by the model. Shown as the assistant's words, never as a fit result.
    reply: str | None
    proposal_id: uuid.UUID | None
    model: str
    steps: list[RunStep]
    model_calls: int
    input_tokens: int
    output_tokens: int
    cost_microusd: int
    latency_ms: int | None


def _view(run: AgentRun, steps: list[ToolCallLog]) -> AssistantRun:
    return AssistantRun(
        id=run.id,
        status=run.status,
        failure_code=run.failure_code,
        message=FAILURE_MESSAGES.get(run.failure_code) if run.failure_code else None,
        reply=run.reply,
        proposal_id=run.proposal_id,
        model=run.model,
        steps=[RunStep(tool=step.tool, ok=step.ok) for step in steps],
        model_calls=run.model_calls or 0,
        input_tokens=run.input_tokens or 0,
        output_tokens=run.output_tokens or 0,
        cost_microusd=run.cost_microusd or 0,
        latency_ms=run.latency_ms,
    )


class AssistantDisabled(Exception):
    pass


@router.get("/assistant", operation_id="assistantInfo", responses=UNAUTHORIZED)
def assistant_info(
    request: Request,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> AssistantInfo:
    provider = request.app.state.model_provider
    return AssistantInfo(
        enabled=provider is not None,
        model=provider.model if provider else None,
        runs_left_today=agent_runs.runs_left_today(db, user, request.app.state.settings)
        if provider
        else 0,
        max_request_chars=MAX_REQUEST_CHARS,
    )


@router.post(
    "/projects/{project_id}/assistant-runs",
    operation_id="startAssistantRun",
    status_code=202,
    responses=ERRORS,
)
def start_run(
    project_id: uuid.UUID,
    body: StartRunRequest,
    request: Request,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> AssistantRun:
    state = request.app.state
    if state.model_provider is None:
        raise AssistantDisabled
    run = agent_runs.start(
        db, user, project_id, body.base_revision, body.request, state.model_provider, state.settings
    )
    view = _view(run, [])
    state.agent_executor.submit(
        agent_runs.execute, state.session_factory, run.id, state.model_provider, state.settings
    )
    return view


@router.get(
    "/projects/{project_id}/assistant-runs/{run_id}",
    operation_id="getAssistantRun",
    responses=ERRORS,
)
def get_run(
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> AssistantRun:
    return _view(*agent_runs.get(db, user, project_id, run_id, request.app.state.settings))


@router.post(
    "/projects/{project_id}/assistant-runs/{run_id}/cancel",
    operation_id="cancelAssistantRun",
    responses=ERRORS,
)
def cancel_run(
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> AssistantRun:
    return _view(
        *agent_runs.request_cancel(db, user, project_id, run_id, request.app.state.settings)
    )
