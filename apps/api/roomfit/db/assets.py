"""3D looks of saved pieces, and the ledger that caps paid generation."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

from roomfit.assets.jobs import START, schedule_model_deletion
from roomfit.db.library import get_item, photo_of
from roomfit.db.models import AssetSpend, FurnitureAsset, LibraryItem
from roomfit.jobs.queue import enqueue

# One lock for every account: the monthly cap is shared by all of them.
SPEND_LOCK = 0x524F4F4D_46495433  # "ROOMFIT3"


class AssetNotFound(Exception):
    pass


class AssetNotReady(Exception):
    pass


class NoPhoto(Exception):
    pass


class OverCap(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def asset_of(session: Session, item_id: uuid.UUID) -> FurnitureAsset | None:
    return session.scalar(select(FurnitureAsset).where(FurnitureAsset.library_item_id == item_id))


def assets_of(session: Session, owner_id: uuid.UUID) -> dict[uuid.UUID, FurnitureAsset]:
    rows = session.scalars(select(FurnitureAsset).where(FurnitureAsset.owner_id == owner_id))
    return {asset.library_item_id: asset for asset in rows}


def get_for_item(session: Session, owner_id: uuid.UUID, item_id: uuid.UUID) -> FurnitureAsset:
    get_item(session, owner_id, item_id)
    asset = asset_of(session, item_id)
    if asset is None:
        raise AssetNotFound
    return asset


def get_owned(session: Session, owner_id: uuid.UUID, asset_id: uuid.UUID) -> FurnitureAsset:
    asset = session.scalar(
        select(FurnitureAsset).where(
            FurnitureAsset.id == asset_id, FurnitureAsset.owner_id == owner_id
        )
    )
    if asset is None:
        raise AssetNotFound
    return asset


def _has_file(asset: FurnitureAsset) -> bool:
    return asset.source in ("upload", "generated")


def _clear(session: Session, item: LibraryItem) -> None:
    old = asset_of(session, item.id)
    if old is not None:
        if _has_file(old):
            schedule_model_deletion(session, [old.id])
        session.delete(old)
        session.flush()


def start_new(
    session: Session, owner_id: uuid.UUID, item_id: uuid.UUID, **fields: Any
) -> FurnitureAsset:
    """Replaces the piece's model. Uncommitted: the caller stores any file, then commits."""
    item = get_item(session, owner_id, item_id, lock=True)
    _clear(session, item)
    asset = FurnitureAsset(
        id=uuid.uuid4(), owner_id=owner_id, library_item_id=item.id, front_deg=0, **fields
    )
    session.add(asset)
    session.flush()
    return asset


def _month_start() -> datetime:
    now = datetime.now(UTC)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


# Room suggestions (roomfit/roomscan) share the ledger under their own caps.
ROOM_PREFIX = "room:"


def _kind(room: bool) -> ColumnElement[bool]:
    is_room = AssetSpend.provider.startswith(ROOM_PREFIX)
    return is_room if room else ~is_room


def spent_this_month(session: Session, *, room: bool = False) -> int:
    return (
        session.scalar(
            select(func.coalesce(func.sum(AssetSpend.cost_cents), 0)).where(
                AssetSpend.created_at >= _month_start(), _kind(room)
            )
        )
        or 0
    )


def generations_this_month(session: Session, *, room: bool = False) -> int:
    """Paid calls this month across all accounts, for the operator's view."""
    return (
        session.scalar(
            select(func.count()).where(AssetSpend.created_at >= _month_start(), _kind(room))
        )
        or 0
    )


def user_generations_this_month(session: Session, user_id: uuid.UUID, *, room: bool = False) -> int:
    return (
        session.scalar(
            select(func.count()).where(
                AssetSpend.user_id == user_id,
                AssetSpend.created_at >= _month_start(),
                _kind(room),
            )
        )
        or 0
    )


def start_generation(
    session: Session,
    owner_id: uuid.UUID,
    item_id: uuid.UUID,
    *,
    provider: str,
    cost_cents: int,
    monthly_cap_cents: int,
    user_monthly: int,
) -> FurnitureAsset:
    """Checks the caps, records the spend and queues the paid start, in one transaction.

    The spend is counted when the task is queued, so the caps hold even if
    the service later fails or refunds it."""
    session.execute(select(func.pg_advisory_xact_lock(SPEND_LOCK)))
    item = get_item(session, owner_id, item_id, lock=True)
    photo = photo_of(session, item.id)
    if photo is None or photo.status != "ready":
        raise NoPhoto
    if user_generations_this_month(session, owner_id) >= user_monthly:
        raise OverCap(
            f"You've made {user_monthly} 3D models from photos this month, the most allowed."
        )
    if spent_this_month(session) + cost_cents > monthly_cap_cents:
        raise OverCap("This month's budget for making 3D models has been used.")
    asset = start_new(
        session, owner_id, item_id, source="generated", status="processing", provider=provider
    )
    session.add(
        AssetSpend(id=uuid.uuid4(), user_id=owner_id, provider=provider, cost_cents=cost_cents)
    )
    # Paid: run once and never retried, so a task is never started twice.
    enqueue(session, START, {"asset_id": str(asset.id)}, max_attempts=1)
    session.commit()
    session.refresh(asset)
    return asset


def approve(
    session: Session,
    owner_id: uuid.UUID,
    item_id: uuid.UUID,
    *,
    front_deg: int,
    width_mm: int,
    depth_mm: int,
    height_mm: int,
) -> tuple[FurnitureAsset, LibraryItem]:
    """The user turned the model to face front and confirmed the piece's real size."""
    item = get_item(session, owner_id, item_id, lock=True)
    asset = asset_of(session, item.id)
    if asset is None:
        raise AssetNotFound
    if asset.status != "ready":
        raise AssetNotReady
    asset.front_deg = front_deg
    asset.approved_at = func.now()
    item.width_mm, item.depth_mm, item.height_mm = width_mm, depth_mm, height_mm
    item.dimension_source = "user_confirmed"
    item.updated_at = func.now()
    session.commit()
    session.refresh(asset)
    session.refresh(item)
    return asset, item


def remove(session: Session, owner_id: uuid.UUID, item_id: uuid.UUID) -> None:
    item = get_item(session, owner_id, item_id, lock=True)
    if asset_of(session, item.id) is None:
        raise AssetNotFound
    _clear(session, item)
    session.commit()
