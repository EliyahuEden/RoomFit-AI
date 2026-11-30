"""The cost ledger. Money is reserved before a model call and settled after it.

Every check-and-insert runs under one database-wide advisory lock, so parallel
requests cannot all see the same remaining budget. Rows keep counting after the
user or run is deleted: deleting an account must not reset the global cap.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from roomfit.agent.pricing import cost_microusd
from roomfit.agent.provider import Usage
from roomfit.db.models import LlmCall

_LOCK_KEY = 0x524F4F4D  # "ROOM"


class QuotaExceeded(Exception):
    def __init__(self, scope: str) -> None:
        super().__init__(scope)
        self.scope = scope  # "monthly", "daily_cost", "daily_runs"


def lock_budget(db: Session) -> None:
    """Held until the surrounding transaction ends."""
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _LOCK_KEY})


def start_of_day(now: datetime) -> datetime:
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def spent_microusd(db: Session, since: datetime, user_id: uuid.UUID | None = None) -> int:
    query = select(func.coalesce(func.sum(LlmCall.cost_microusd), 0)).where(
        LlmCall.created_at >= since
    )
    if user_id is not None:
        query = query.where(LlmCall.user_id == user_id)
    return int(db.scalar(query) or 0)


def reserve(
    db: Session,
    *,
    user_id: uuid.UUID,
    run_id: uuid.UUID | None,
    model: str,
    amount_microusd: int,
    monthly_cap_microusd: int,
    user_daily_cap_microusd: int,
) -> uuid.UUID:
    lock_budget(db)
    now = datetime.now(UTC)
    month = start_of_day(now).replace(day=1)
    if spent_microusd(db, month) + amount_microusd > monthly_cap_microusd:
        db.rollback()
        raise QuotaExceeded("monthly")
    if spent_microusd(db, start_of_day(now), user_id) + amount_microusd > user_daily_cap_microusd:
        db.rollback()
        raise QuotaExceeded("daily_cost")
    call = LlmCall(
        id=uuid.uuid4(),
        user_id=user_id,
        run_id=run_id,
        model=model,
        reserved_microusd=amount_microusd,
        # Counted as spent until settled, so a crash can only overcount.
        cost_microusd=amount_microusd,
        outcome="reserved",
        created_at=now,
    )
    db.add(call)
    db.commit()
    return call.id


def settle(
    db: Session,
    call_id: uuid.UUID,
    *,
    outcome: str,
    latency_ms: int,
    usage: Usage | None,
    may_have_been_billed: bool = True,
    request_id: str | None = None,
) -> int:
    """Record what happened and return the cost now counted."""
    call = db.get(LlmCall, call_id)
    assert call is not None
    if usage is not None:
        call.cost_microusd = cost_microusd(call.model, usage)
        call.input_tokens = usage.input_tokens
        call.output_tokens = usage.output_tokens
        call.cache_read_tokens = usage.cache_read_tokens
        call.cache_write_tokens = usage.cache_write_tokens
    elif not may_have_been_billed:
        call.cost_microusd = 0
    # Otherwise the reservation stays: the real cost is unknown.
    call.outcome = outcome[:40]
    call.latency_ms = latency_ms
    call.request_id = request_id[:100] if request_id else None
    cost = call.cost_microusd
    db.commit()
    return cost
