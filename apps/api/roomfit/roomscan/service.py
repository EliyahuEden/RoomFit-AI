"""Suggest a room from its photos, within the spending caps, as an estimated draft."""

import math
import uuid
from dataclasses import dataclass

from pydantic import ValidationError
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from roomfit.config import Settings
from roomfit.db.assets import ROOM_PREFIX, SPEND_LOCK, spent_this_month
from roomfit.db.assets import user_generations_this_month as used_this_month
from roomfit.db.models import AssetSpend, Photo
from roomfit.db.photos import get_photo
from roomfit.db.repository import lock_project
from roomfit.geometry.models import (
    MAX_COORD_MM,
    Door,
    Opening,
    Room,
    Window,
    openings_problem,
    room_shape_problem,
)
from roomfit.photos import keys
from roomfit.roomscan.providers import RoomGuess, RoomVisionProvider, SuggestionFailed
from roomfit.storage import ObjectStore

HEX = "0123456789abcdef"


class NotEnoughPhotos(Exception):
    """The message is shown to the user."""


class SuggestionLimit(Exception):
    """A cap was reached. The message is shown to the user."""


@dataclass(frozen=True)
class LeftOut:
    name: str
    reason: str


@dataclass(frozen=True)
class Draft:
    room: Room
    notes: list[str]
    left_out: list[LeftOut]
    cost_cents: int


def is_hex(colour: str | None) -> bool:
    return bool(
        colour
        and len(colour) == 7
        and colour[0] == "#"
        and all(c in HEX for c in colour[1:].lower())
    )


def cents(microusd: int) -> int:
    return math.ceil(microusd / 10_000)


def suggest(
    db: Session,
    settings: Settings,
    provider: RoomVisionProvider,
    store: ObjectStore,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    photo_ids: list[uuid.UUID],
) -> Draft:
    """Reserves the most the call can cost, calls the service, then records the real cost.

    The reservation is committed before the call, so concurrent requests can't
    pass the caps together, and a crash mid-call still counts against them."""
    ids = list(dict.fromkeys(photo_ids))
    if not 1 <= len(ids) <= settings.room_vision_max_photos:
        raise NotEnoughPhotos(f"Choose between 1 and {settings.room_vision_max_photos} photos.")
    lock_project(db, user_id, project_id, "edit")
    photos: list[Photo] = [get_photo(db, user_id, project_id, i) for i in ids]
    if any(p.status != "ready" for p in photos):
        raise NotEnoughPhotos("Wait until every chosen photo is ready.")
    images = [store.get(keys.image_key(p.id)) for p in photos]

    label = ROOM_PREFIX + provider.name
    reserved = cents(provider.worst_case_microusd(len(images)))
    db.execute(select(func.pg_advisory_xact_lock(SPEND_LOCK)))
    if used_this_month(db, user_id, room=True) >= settings.room_vision_user_monthly:
        raise SuggestionLimit(
            f"You've asked for {settings.room_vision_user_monthly} room suggestions this "
            "month, the most allowed."
        )
    if provider.name != "fixture" and (
        spent_this_month(db, room=True) + reserved > settings.room_vision_monthly_cap_cents
    ):
        raise SuggestionLimit("This month's budget for room suggestions has been used.")
    spend = AssetSpend(id=uuid.uuid4(), user_id=user_id, provider=label, cost_cents=reserved)
    db.add(spend)
    db.commit()

    try:
        result = provider.suggest(images)
    except SuggestionFailed as error:
        _settle(db, spend.id, cents(error.billed_microusd))
        raise
    cost = cents(result.cost_microusd)
    _settle(db, spend.id, cost)
    room, notes, left_out = draft_room(result.guess)
    return Draft(room, notes, left_out, cost)


def _settle(db: Session, spend_id: uuid.UUID, cost_cents: int) -> None:
    db.execute(update(AssetSpend).where(AssetSpend.id == spend_id).values(cost_cents=cost_cents))
    db.commit()


def draft_room(guess: RoomGuess) -> tuple[Room, list[str], list[LeftOut]]:
    """The guess as an estimated room. Openings that can't be placed are listed."""
    notes = list(guess.notes)
    xs = [x for x, _ in guess.corners_mm]
    ys = [y for _, y in guess.corners_mm]
    outline = [(x - min(xs), y - min(ys)) for x, y in guess.corners_mm]
    if max(max(x for x, _ in outline), max(y for _, y in outline)) > MAX_COORD_MM:
        raise SuggestionFailed("The suggested room is far too large to be right.")
    problem = room_shape_problem(outline)
    if problem:
        raise SuggestionFailed(f"The suggested outline can't be used: {problem}")
    ceiling = min(max(guess.ceiling_height_mm, 1_500), 10_000)
    if ceiling != guess.ceiling_height_mm:
        notes.append(f"The suggested ceiling height was changed to {ceiling} mm.")

    kept: list[Door | Window] = []
    left_out: list[LeftOut] = []
    counts = {"door": 0, "window": 0}
    for opening in guess.openings:
        counts[opening.kind] += 1
        name = f"{opening.kind.capitalize()} {counts[opening.kind]}"
        item_id = f"suggested-{opening.kind}-{counts[opening.kind]}"
        try:
            made: Door | Window
            if opening.kind == "door":
                made = Door(
                    kind="door",
                    id=item_id,
                    name=name,
                    wall_index=opening.wall_index,
                    offset_mm=opening.offset_mm,
                    width_mm=opening.width_mm,
                    height_mm=opening.height_mm,
                    door_type="hinged",
                    hinge="near",
                    swing="inward",
                    open_angle_deg=90,
                    track_depth_mm=0,
                )
            else:
                made = Window(
                    kind="window",
                    id=item_id,
                    name=name,
                    wall_index=opening.wall_index,
                    offset_mm=opening.offset_mm,
                    width_mm=opening.width_mm,
                    height_mm=opening.height_mm,
                    sill_height_mm=opening.sill_height_mm,
                )
        except ValidationError:
            left_out.append(LeftOut(name, "Its suggested size is outside what RoomFit allows."))
            continue
        problem = openings_problem(outline, ceiling, [*kept, made])
        if problem:
            left_out.append(LeftOut(name, problem))
            continue
        kept.append(made)

    look = {
        part: {"color": colour}
        for part, colour in (("walls", guess.wall_color), ("floor", guess.floor_color))
        if colour
        and len(colour) == 7
        and colour[0] == "#"
        and all(c in HEX for c in colour[1:].lower())
    }
    openings: list[Opening] = list(kept)
    room = Room.model_validate(
        {
            "vertices": [{"x_mm": x, "y_mm": y} for x, y in outline],
            "ceiling_height_mm": ceiling,
            "openings": [o.model_dump(mode="json") for o in openings],
            "features_confirmed": False,
            "size_estimated": True,
            "geometry_status": "estimated",
            "look": {k: {"color": v["color"].lower()} for k, v in look.items()} or None,
        }
    )
    return room, notes, left_out
