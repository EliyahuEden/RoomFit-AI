"""Assistant runs: starting them within limits, executing them, and recording what happened."""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from roomfit.agent.loop import (
    PROMPT_VERSION,
    BudgetRefused,
    Limits,
    RunResult,
    RunStatus,
    run_agent,
)
from roomfit.agent.pricing import worst_case_microusd
from roomfit.agent.provider import ModelProvider, Usage
from roomfit.agent.tools import TOOLS_VERSION, CandidateSession, ToolOutcome
from roomfit.config import Settings
from roomfit.db import budget, proposals, repository
from roomfit.db.models import AgentRun, LlmCall, ToolCallLog
from roomfit.geometry import ENGINE_VERSION, SceneDocument
from roomfit.geometry.models import SCHEMA_VERSION
from roomfit.proposals.operations import InvalidOperation

logger = logging.getLogger("roomfit.agent")

ACTIVE = ("queued", "running")
# A run still "active" this long after its own deadline was lost with its process.
INTERRUPTED_GRACE = timedelta(seconds=60)


class RunNotFound(Exception):
    pass


class RunAlreadyActive(Exception):
    pass


def microusd(dollars: Decimal) -> int:
    return int(dollars * 1_000_000)


def limits_from(settings: Settings) -> Limits:
    return Limits(
        max_model_calls=settings.llm_max_model_calls_per_run,
        max_tool_calls=settings.llm_max_tool_calls_per_run,
        max_input_tokens=settings.llm_max_input_tokens_per_call,
        request_timeout_seconds=settings.llm_request_timeout_seconds,
        run_timeout_seconds=settings.llm_run_timeout_seconds,
    )


def runs_left_today(db: Session, user_id: uuid.UUID, settings: Settings) -> int:
    today = budget.start_of_day(datetime.now(UTC))
    used = db.scalar(
        select(func.count()).where(AgentRun.user_id == user_id, AgentRun.created_at >= today)
    )
    return max(0, settings.llm_user_daily_runs - int(used or 0))


def start(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    base_revision: int,
    request: str,
    provider: ModelProvider,
    settings: Settings,
) -> AgentRun:
    project, _ = repository.get_project(db, owner_id, project_id, "edit")
    if project.current_revision != base_revision:
        raise proposals.ProposalStale(project.current_revision)
    # The lock makes "count, then insert" one step, so limits cannot be raced past.
    budget.lock_budget(db)
    _expire_interrupted(db, settings, AgentRun.user_id == owner_id)
    if db.scalar(
        select(func.count()).where(AgentRun.user_id == owner_id, AgentRun.status.in_(ACTIVE))
    ):
        db.rollback()
        raise RunAlreadyActive
    if runs_left_today(db, owner_id, settings) <= 0:
        db.rollback()
        raise budget.QuotaExceeded("daily_runs")
    run = AgentRun(
        id=uuid.uuid4(),
        project_id=project_id,
        user_id=owner_id,
        base_revision=base_revision,
        request=request,
        status="queued",
        provider=provider.name,
        model=provider.model,
        prompt_version=PROMPT_VERSION,
        tools_version=TOOLS_VERSION,
        engine_version=ENGINE_VERSION,
        schema_version=SCHEMA_VERSION,
        cancel_requested=False,
        created_at=datetime.now(UTC),
    )
    db.add(run)
    db.commit()
    return run


class _DatabaseRecorder:
    """Writes each step in its own short transaction, so progress is visible at once."""

    def __init__(
        self,
        factory: sessionmaker[Session],
        run_id: uuid.UUID,
        user_id: uuid.UUID,
        provider: ModelProvider,
        settings: Settings,
    ) -> None:
        self.factory = factory
        self.run_id = run_id
        self.user_id = user_id
        self.provider = provider
        self.settings = settings

    def reserve(self, input_token_bound: int) -> object:
        amount = worst_case_microusd(
            self.provider.model, input_token_bound, self.provider.max_output_tokens
        )
        with self.factory() as db:
            try:
                return budget.reserve(
                    db,
                    user_id=self.user_id,
                    run_id=self.run_id,
                    model=self.provider.model,
                    amount_microusd=amount,
                    monthly_cap_microusd=microusd(self.settings.llm_monthly_cost_cap_usd),
                    user_daily_cap_microusd=microusd(self.settings.llm_user_daily_cost_cap_usd),
                )
            except budget.QuotaExceeded as refused:
                raise BudgetRefused(refused.scope) from refused

    def settle(
        self,
        reservation: object,
        *,
        outcome: str,
        latency_ms: int,
        usage: Usage | None,
        may_have_been_billed: bool,
        request_id: str | None,
    ) -> None:
        assert isinstance(reservation, uuid.UUID)
        with self.factory() as db:
            budget.settle(
                db,
                reservation,
                outcome=outcome,
                latency_ms=latency_ms,
                usage=usage,
                may_have_been_billed=may_have_been_billed,
                request_id=request_id,
            )

    def tool(self, sequence: int, name: str, outcome: ToolOutcome, latency_ms: int) -> None:
        with self.factory() as db:
            db.add(
                ToolCallLog(
                    run_id=self.run_id,
                    sequence=sequence,
                    tool=name,
                    ok=outcome.ok,
                    error_code=outcome.error_code,
                    arguments=outcome.arguments,
                    latency_ms=latency_ms,
                )
            )
            db.commit()

    def cancelled(self) -> bool:
        with self.factory() as db:
            run = db.get(AgentRun, self.run_id)
            # Deleted with its project or account counts as cancelled.
            return run is None or run.cancel_requested or run.status not in ACTIVE


def execute(
    factory: sessionmaker[Session],
    run_id: uuid.UUID,
    provider: ModelProvider,
    settings: Settings,
) -> None:
    """Runs on a background thread. Always leaves the run in a final state."""
    try:
        _execute(factory, run_id, provider, settings)
    except Exception as error:
        logger.error("run %s crashed: %s", run_id, type(error).__name__)
        with factory() as db:
            _finish(db, run_id, RunResult(RunStatus.FAILED, failure_code="internal_error"), None)


def _execute(
    factory: sessionmaker[Session],
    run_id: uuid.UUID,
    provider: ModelProvider,
    settings: Settings,
) -> None:
    with factory() as db:
        run = db.get(AgentRun, run_id)
        if run is None or run.status != "queued":
            return
        user_id, project_id, base_revision, request = (
            run.user_id,
            run.project_id,
            run.base_revision,
            run.request,
        )
        run.status = "running"
        db.commit()
        # Read through the owner-scoped function, like every other reader.
        project, scene = repository.get_project(db, user_id, project_id, "edit")
        if project.current_revision != base_revision:
            _finish(db, run_id, RunResult(RunStatus.FAILED, failure_code="room_changed"), None)
            return

    recorder = _DatabaseRecorder(factory, run_id, user_id, provider, settings)
    result = run_agent(provider, _session(scene), request, limits_from(settings), recorder)

    with factory() as db:
        proposal_id = None
        submission = result.submission
        if submission is not None:
            if recorder.cancelled():
                result = _replace(result, RunStatus.CANCELLED, None)
            else:
                try:
                    proposal, _ = proposals.create(
                        db,
                        user_id,
                        project_id,
                        base_revision,
                        submission.title,
                        submission.operations,
                        source="assistant",
                        notes=submission.reasons,
                        agent_run_id=run_id,
                    )
                    proposal_id = proposal.id
                except proposals.ProposalStale:
                    db.rollback()
                    result = _replace(result, RunStatus.FAILED, "room_changed")
                except proposals.TooManyProposals:
                    db.rollback()
                    result = _replace(result, RunStatus.FAILED, "proposal_limit")
                except InvalidOperation:
                    db.rollback()
                    result = _replace(result, RunStatus.FAILED, "invalid_proposal")
        _finish(db, run_id, result, proposal_id)


def _session(scene: SceneDocument) -> CandidateSession:
    return CandidateSession(scene, new_id=lambda: str(uuid.uuid4()))


def _replace(result: RunResult, status: RunStatus, code: str | None) -> RunResult:
    result.status, result.failure_code, result.submission = status, code, None
    return result


def _finish(
    db: Session, run_id: uuid.UUID, result: RunResult, proposal_id: uuid.UUID | None
) -> None:
    run = db.get(AgentRun, run_id)
    if run is None:
        return
    now = datetime.now(UTC)
    run.status = result.status.value
    run.failure_code = result.failure_code
    run.reply = result.reply or None
    run.proposal_id = proposal_id
    run.model_calls = result.model_calls
    run.tool_calls = result.tool_calls
    run.input_tokens = result.usage.input_tokens
    run.output_tokens = result.usage.output_tokens
    run.cost_microusd = int(
        db.scalar(
            select(func.coalesce(func.sum(LlmCall.cost_microusd), 0)).where(
                LlmCall.run_id == run_id
            )
        )
        or 0
    )
    run.latency_ms = round((now - run.created_at).total_seconds() * 1000)
    run.finished_at = now
    db.commit()
    # Ids, outcomes and numbers only: never the request, the room or the reply.
    logger.info(
        "run %s finished status=%s code=%s model_calls=%d tool_calls=%d cost_microusd=%d "
        "latency_ms=%d",
        run_id,
        run.status,
        run.failure_code,
        run.model_calls,
        run.tool_calls,
        run.cost_microusd,
        run.latency_ms,
    )


def _expire_interrupted(db: Session, settings: Settings, *where: object) -> None:
    cutoff = datetime.now(UTC) - (
        timedelta(seconds=settings.llm_run_timeout_seconds) + INTERRUPTED_GRACE
    )
    query = select(AgentRun).where(
        AgentRun.status.in_(ACTIVE),
        AgentRun.created_at < cutoff,
        *where,  # type: ignore[arg-type]
    )
    for run in db.scalars(query):
        run.status, run.failure_code = "failed", "interrupted"
        run.finished_at = datetime.now(UTC)


def get(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    settings: Settings,
) -> tuple[AgentRun, list[ToolCallLog]]:
    repository.get_project(db, owner_id, project_id, "edit")
    _expire_interrupted(db, settings, AgentRun.id == run_id, AgentRun.project_id == project_id)
    db.commit()
    run = db.get(AgentRun, run_id, populate_existing=True)
    # A run, and the request typed into it, belongs to whoever started it.
    if run is None or run.project_id != project_id or run.user_id != owner_id:
        raise RunNotFound
    steps = db.scalars(
        select(ToolCallLog).where(ToolCallLog.run_id == run_id).order_by(ToolCallLog.sequence)
    )
    return run, list(steps)


def request_cancel(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    settings: Settings,
) -> tuple[AgentRun, list[ToolCallLog]]:
    run, _ = get(db, owner_id, project_id, run_id, settings)
    if run.status in ACTIVE:
        run.cancel_requested = True
        db.commit()
    return get(db, owner_id, project_id, run_id, settings)
