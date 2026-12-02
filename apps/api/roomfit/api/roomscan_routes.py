"""Stage B of photos to room: ask a vision model to suggest the room (docs/10).

Off unless the owner turns it on. The answer is an estimated room for the
user to check in the room builder; nothing is saved until they do.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from roomfit.api.photo_routes import store_of
from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.config import Settings
from roomfit.db.assets import user_generations_this_month
from roomfit.db.session import get_session
from roomfit.geometry.models import Room
from roomfit.roomscan import service
from roomfit.roomscan.providers import build_provider, why_off

router = APIRouter()


class SuggestionsOff(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class SuggestionAvailability(BaseModel):
    available: bool
    reason: str | None
    # The fixed test suggestion, not read from photos.
    test_service: bool
    used_this_month: int
    allowed_per_month: int
    max_photos: int


class SuggestionRequest(BaseModel):
    photo_ids: Annotated[list[uuid.UUID], Field(min_length=1, max_length=12)]


class LeftOutOpening(BaseModel):
    name: str
    reason: str


class RoomSuggestion(BaseModel):
    # Always estimated: walls, ceiling, openings and colours are guesses.
    room: Room
    notes: list[str]
    # Doors and windows the service saw that couldn't be placed, and why.
    left_out: list[LeftOutOpening]
    test_service: bool
    cost_cents: int


@router.get(
    "/api/v1/room-suggestions",
    operation_id="roomSuggestionAvailability",
    responses=UNAUTHORIZED,
)
def availability(
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> SuggestionAvailability:
    settings: Settings = request.app.state.settings
    reason = why_off(settings)
    return SuggestionAvailability(
        available=reason is None,
        reason=reason,
        test_service=settings.room_vision_provider == "fixture" and reason is None,
        used_this_month=user_generations_this_month(db, user_id, room=True),
        allowed_per_month=settings.room_vision_user_monthly,
        max_photos=settings.room_vision_max_photos,
    )


@router.post(
    "/api/v1/projects/{project_id}/room-suggestion",
    operation_id="suggestRoom",
    responses=UNAUTHORIZED
    | NOT_FOUND
    | {
        409: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
    },
)
async def suggest_room(
    project_id: uuid.UUID,
    body: SuggestionRequest,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> RoomSuggestion:
    settings: Settings = request.app.state.settings
    reason = why_off(settings)
    provider = build_provider(settings)
    if reason is not None or provider is None:
        raise SuggestionsOff(reason or "Room suggestions are off.")
    store = store_of(request)

    def run() -> RoomSuggestion:
        draft = service.suggest(db, settings, provider, store, user_id, project_id, body.photo_ids)
        return RoomSuggestion(
            room=draft.room,
            notes=draft.notes,
            left_out=[LeftOutOpening(name=x.name, reason=x.reason) for x in draft.left_out],
            test_service=provider.name == "fixture",
            cost_cents=draft.cost_cents,
        )

    return await run_in_threadpool(run)
