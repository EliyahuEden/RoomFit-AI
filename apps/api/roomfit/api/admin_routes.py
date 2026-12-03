"""The operator's view: usage, unexpected errors, assistant runs and paid services.

Only accounts listed in ROOMFIT_ADMIN_USER_IDS can use it; everyone else gets
404, so the routes don't advertise themselves. It shows counts, error
locations, and the shape of assistant runs (tools, outcomes, cost), never room
contents, photos or what anyone typed.
"""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.auth import current_user_id
from roomfit.config import Settings
from roomfit.db import assets
from roomfit.db.models import (
    AgentRun,
    ErrorEvent,
    FurnitureAsset,
    LibraryItem,
    LlmCall,
    Photo,
    Project,
    Proposal,
    RoomSurface,
    ShareLink,
    ToolCallLog,
    User,
    UserSession,
)
from roomfit.db.session import get_session

router = APIRouter(prefix="/api/v1/admin")


class NotAdmin(Exception):
    pass


def admin_user(request: Request, user: uuid.UUID = Depends(current_user_id)) -> uuid.UUID:
    settings: Settings = request.app.state.settings
    if user not in settings.admin_user_ids:
        raise NotAdmin
    return user


class Count(BaseModel):
    label: str
    total: int
    last_7_days: int | None


class PaidService(BaseModel):
    """A paid generation service: whether it's on, and this month's use against its caps."""

    name: str
    provider: str
    # "disabled" or "fixture" means nothing is paid for.
    paid: bool
    uses_this_month: int
    spent_this_month_usd: float
    monthly_cap_usd: float
    per_account_monthly: int


class Overview(BaseModel):
    counts: list[Count]
    active_sessions: int
    errors_last_24_hours: int
    assistant_cost_this_month_usd: float
    assistant_monthly_cap_usd: float
    paid_services: list[PaidService]


def _paid_services(db: Session, settings: Settings) -> list[PaidService]:
    def service(
        name: str, provider: str, room: bool, cap_cents: int, per_account: int
    ) -> PaidService:
        return PaidService(
            name=name,
            provider=provider,
            paid=provider not in ("disabled", "fixture"),
            uses_this_month=assets.generations_this_month(db, room=room),
            spent_this_month_usd=assets.spent_this_month(db, room=room) / 100,
            monthly_cap_usd=cap_cents / 100,
            per_account_monthly=per_account,
        )

    return [
        service(
            "3D models from photos",
            settings.asset_provider,
            False,
            settings.asset_monthly_cap_cents,
            settings.asset_user_monthly,
        ),
        service(
            "Rooms suggested from photos",
            settings.room_vision_provider,
            True,
            settings.room_vision_monthly_cap_cents,
            settings.room_vision_user_monthly,
        ),
    ]


class ErrorRow(BaseModel):
    occurred_at: datetime
    method: str
    route: str
    error_type: str
    location: str | None
    count: int


class ToolStep(BaseModel):
    tool: str
    ok: bool
    error_code: str | None
    latency_ms: int


class RunRow(BaseModel):
    created_at: datetime
    status: str
    failure_code: str | None
    provider: str
    model: str
    prompt_version: str
    tools_version: str
    model_calls: int | None
    cost_usd: float | None
    latency_ms: int | None
    steps: list[ToolStep]


def _count(
    db: Session, label: str, model: type, created: InstrumentedAttribute[datetime], since: datetime
) -> Count:
    total = db.scalar(select(func.count()).select_from(model)) or 0
    recent = db.scalar(select(func.count()).select_from(model).where(created >= since)) or 0
    return Count(label=label, total=total, last_7_days=recent)


@router.get("/overview", operation_id="adminOverview", responses=UNAUTHORIZED | NOT_FOUND)
def overview(
    request: Request, db: Session = Depends(get_session), _admin: uuid.UUID = Depends(admin_user)
) -> Overview:
    now = datetime.now(UTC)
    week = now - timedelta(days=7)
    month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    settings: Settings = request.app.state.settings
    applied = db.scalar(select(func.count()).where(Proposal.state == "applied")) or 0
    cost = db.scalar(
        select(func.coalesce(func.sum(LlmCall.cost_microusd), 0)).where(LlmCall.created_at >= month)
    )
    return Overview(
        counts=[
            _count(db, "Accounts", User, User.created_at, week),
            _count(db, "Rooms", Project, Project.created_at, week),
            _count(db, "Photos", Photo, Photo.created_at, week),
            _count(db, "Saved pieces", LibraryItem, LibraryItem.created_at, week),
            _count(db, "3D models", FurnitureAsset, FurnitureAsset.created_at, week),
            _count(db, "Surface textures", RoomSurface, RoomSurface.created_at, week),
            _count(db, "Share links", ShareLink, ShareLink.created_at, week),
            _count(db, "Suggestions", Proposal, Proposal.created_at, week),
            Count(label="Suggestions applied", total=applied, last_7_days=None),
            _count(db, "Assistant requests", AgentRun, AgentRun.created_at, week),
        ],
        active_sessions=db.scalar(select(func.count()).where(UserSession.expires_at > now)) or 0,
        errors_last_24_hours=db.scalar(
            select(func.count()).where(ErrorEvent.occurred_at >= now - timedelta(days=1))
        )
        or 0,
        assistant_cost_this_month_usd=round((cost or 0) / 1_000_000, 4),
        assistant_monthly_cap_usd=float(settings.llm_monthly_cost_cap_usd),
        paid_services=_paid_services(db, settings),
    )


@router.get("/errors", operation_id="adminErrors", responses=UNAUTHORIZED | NOT_FOUND)
def errors(
    db: Session = Depends(get_session), _admin: uuid.UUID = Depends(admin_user)
) -> list[ErrorRow]:
    """The last 30 days, grouped by place, most recent first."""
    rows = db.execute(
        select(
            func.max(ErrorEvent.occurred_at),
            ErrorEvent.method,
            ErrorEvent.route,
            ErrorEvent.error_type,
            ErrorEvent.location,
            func.count(),
        )
        .group_by(ErrorEvent.method, ErrorEvent.route, ErrorEvent.error_type, ErrorEvent.location)
        .order_by(func.max(ErrorEvent.occurred_at).desc())
        .limit(100)
    )
    return [
        ErrorRow(occurred_at=at, method=m, route=r, error_type=t, location=loc, count=n)
        for at, m, r, t, loc, n in rows
    ]


@router.get(
    "/assistant-runs", operation_id="adminAssistantRuns", responses=UNAUTHORIZED | NOT_FOUND
)
def assistant_runs(
    db: Session = Depends(get_session), _admin: uuid.UUID = Depends(admin_user)
) -> list[RunRow]:
    """The 50 most recent runs: their steps and cost, not their content."""
    runs = list(db.scalars(select(AgentRun).order_by(AgentRun.created_at.desc()).limit(50)))
    steps: dict[uuid.UUID, list[ToolStep]] = {run.id: [] for run in runs}
    for log in db.scalars(
        select(ToolCallLog)
        .where(ToolCallLog.run_id.in_(list(steps)))
        .order_by(ToolCallLog.run_id, ToolCallLog.sequence)
    ):
        steps[log.run_id].append(
            ToolStep(tool=log.tool, ok=log.ok, error_code=log.error_code, latency_ms=log.latency_ms)
        )
    return [
        RunRow(
            created_at=run.created_at,
            status=run.status,
            failure_code=run.failure_code,
            provider=run.provider,
            model=run.model,
            prompt_version=run.prompt_version,
            tools_version=run.tools_version,
            model_calls=run.model_calls,
            cost_usd=None if run.cost_microusd is None else run.cost_microusd / 1_000_000,
            latency_ms=run.latency_ms,
            steps=steps[run.id],
        )
        for run in runs
    ]
