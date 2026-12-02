"""Your account: display preferences, and a copy of everything kept about you."""

import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from roomfit.api.routes import UNAUTHORIZED
from roomfit.auth import current_user_id
from roomfit.db.models import (
    AgentRun,
    CatalogFavourite,
    Identity,
    LibraryItem,
    Photo,
    Project,
    Proposal,
    SceneRevision,
    ShareLink,
    User,
)
from roomfit.db.session import get_session
from roomfit.geometry.models import DisplayUnit

router = APIRouter(prefix="/api/v1/account")
EXPORT_VERSION = 1


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The unit new rooms start in. Each room keeps its own.
    default_unit: DisplayUnit = DisplayUnit.CM
    # Turns off animations even where the device doesn't ask for that.
    reduce_motion: bool = False


def preferences_of(db: Session, user_id: uuid.UUID) -> Preferences:
    stored = db.scalar(select(User.preferences).where(User.id == user_id)) or {}
    # Unknown or outdated keys are dropped rather than failing the request.
    known = {k: v for k, v in stored.items() if k in Preferences.model_fields}
    try:
        return Preferences.model_validate(known)
    except ValueError:
        return Preferences()


@router.get("/preferences", operation_id="getPreferences", responses=UNAUTHORIZED)
def get_preferences(
    db: Session = Depends(get_session), user: uuid.UUID = Depends(current_user_id)
) -> Preferences:
    return preferences_of(db, user)


@router.put("/preferences", operation_id="setPreferences", responses=UNAUTHORIZED)
def set_preferences(
    body: Preferences,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Preferences:
    db.execute(update(User).where(User.id == user).values(preferences=body.model_dump(mode="json")))
    db.commit()
    return body


def _when(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


@router.get(
    "/export",
    operation_id="exportAccount",
    responses=UNAUTHORIZED | {200: {"content": {"application/json": {}}}},
    response_class=JSONResponse,
)
def export_account(
    db: Session = Depends(get_session), user: uuid.UUID = Depends(current_user_id)
) -> JSONResponse:
    """Everything stored about you, as one JSON file. Photo files are listed with
    their download addresses rather than embedded, to keep the file small."""
    account = db.get(User, user)
    projects = list(db.scalars(select(Project).where(Project.owner_id == user)))
    rooms: list[dict[str, Any]] = []
    for project in projects:
        revisions = db.scalars(
            select(SceneRevision)
            .where(SceneRevision.project_id == project.id)
            .order_by(SceneRevision.revision)
        )
        proposals = db.scalars(select(Proposal).where(Proposal.project_id == project.id))
        links = db.scalars(select(ShareLink).where(ShareLink.project_id == project.id))
        runs = db.scalars(select(AgentRun).where(AgentRun.project_id == project.id))
        photos = db.scalars(select(Photo).where(Photo.project_id == project.id))
        base = f"/api/v1/projects/{project.id}/photos"
        rooms.append(
            {
                "id": str(project.id),
                "name": project.name,
                "archived": project.archived_at is not None,
                "created_at": _when(project.created_at),
                "updated_at": _when(project.updated_at),
                "current_version": project.current_revision,
                "versions": [
                    {
                        "version": r.revision,
                        "created_at": _when(r.created_at),
                        "origin": r.origin,
                        "scene": r.document,
                    }
                    for r in revisions
                ],
                "suggestions": [
                    {
                        "title": p.title,
                        "source": p.source,
                        "state": p.state,
                        "created_at": _when(p.created_at),
                        "operations": p.operations,
                    }
                    for p in proposals
                ],
                # The link itself is not stored, only a hash, so it can't be exported.
                "share_links": [
                    {
                        "version": link.revision,
                        "created_at": _when(link.created_at),
                        "expires_at": _when(link.expires_at),
                        "turned_off_at": _when(link.revoked_at),
                    }
                    for link in links
                ],
                "assistant_requests": [
                    {
                        "request": run.request,
                        "reply": run.reply,
                        "status": run.status,
                        "created_at": _when(run.created_at),
                    }
                    for run in runs
                ],
                "photos": [
                    {
                        "status": photo.status,
                        "width": photo.width,
                        "height": photo.height,
                        "colours": photo.colours,
                        "created_at": _when(photo.created_at),
                        "download": f"{base}/{photo.id}/image" if photo.status == "ready" else None,
                    }
                    for photo in photos
                ],
            }
        )
    library = []
    for item in db.scalars(select(LibraryItem).where(LibraryItem.owner_id == user)):
        photo = db.scalar(select(Photo).where(Photo.library_item_id == item.id))
        library.append(
            {
                "name": item.name,
                "family_id": item.family_id,
                "finish_id": item.finish_id,
                "color": item.color,
                "accent_color": item.accent_color,
                "width_mm": item.width_mm,
                "depth_mm": item.depth_mm,
                "height_mm": item.height_mm,
                "dimension_source": item.dimension_source,
                "photo_download": (
                    f"/api/v1/library/{item.id}/photo/image"
                    if photo and photo.status == "ready"
                    else None
                ),
            }
        )
    identities = db.scalars(select(Identity).where(Identity.user_id == user))
    favourites = db.scalars(
        select(CatalogFavourite.family_id).where(CatalogFavourite.user_id == user)
    )
    body = {
        "export_version": EXPORT_VERSION,
        "exported_at": datetime.now(UTC).isoformat(),
        "account": {
            "created_at": _when(account.created_at if account else None),
            "sign_in": [
                {"provider": i.issuer, "email": i.email, "created_at": _when(i.created_at)}
                for i in identities
            ],
            "preferences": preferences_of(db, user).model_dump(mode="json"),
        },
        "rooms": rooms,
        "saved_furniture": library,
        "favourite_catalog_pieces": list(favourites),
    }
    day = datetime.now(UTC).strftime("%Y-%m-%d")
    return JSONResponse(
        body,
        headers={"Content-Disposition": f'attachment; filename="roomfit-export-{day}.json"'},
    )
