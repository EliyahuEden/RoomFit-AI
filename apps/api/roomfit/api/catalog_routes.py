"""The furniture catalog and each user's favourite families."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.auth import current_user_id
from roomfit.db.models import CatalogFavourite
from roomfit.db.session import get_session
from roomfit.furniture import CATALOG, Catalog

router = APIRouter(prefix="/api/v1/catalog")

FamilyPath = Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]
ERRORS: dict[int | str, dict[str, Any]] = UNAUTHORIZED | NOT_FOUND


class FamilyNotFound(Exception):
    pass


class Favourites(BaseModel):
    family_ids: list[str]


@router.get("", operation_id="getCatalog")
def get_catalog() -> Catalog:
    # The same for everyone and changed only by a deploy. Small (about 10 kB),
    # so it keeps the API-wide no-store header rather than an exception to it.
    return CATALOG


@router.get("/favourites", operation_id="listFavourites", responses=UNAUTHORIZED)
def list_favourites(
    db: Session = Depends(get_session), user: uuid.UUID = Depends(current_user_id)
) -> Favourites:
    rows = db.scalars(
        select(CatalogFavourite.family_id)
        .where(CatalogFavourite.user_id == user)
        .order_by(CatalogFavourite.created_at, CatalogFavourite.family_id)
    )
    # A family removed from the catalog stays stored but is no longer listed.
    return Favourites(family_ids=[f for f in rows if CATALOG.family(f)])


@router.put(
    "/favourites/{family_id}", operation_id="addFavourite", status_code=204, responses=ERRORS
)
def add_favourite(
    family_id: FamilyPath,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    if CATALOG.family(family_id) is None:
        raise FamilyNotFound
    db.execute(
        insert(CatalogFavourite).values(user_id=user, family_id=family_id).on_conflict_do_nothing()
    )
    db.commit()
    return Response(status_code=204)


@router.delete(
    "/favourites/{family_id}",
    operation_id="removeFavourite",
    status_code=204,
    responses=UNAUTHORIZED,
)
def remove_favourite(
    family_id: FamilyPath,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    db.execute(
        delete(CatalogFavourite).where(
            CatalogFavourite.user_id == user, CatalogFavourite.family_id == family_id
        )
    )
    db.commit()
    return Response(status_code=204)
