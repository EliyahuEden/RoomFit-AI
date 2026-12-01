"""Read-only links to one saved version of a room.

The token is shown once, when the link is made; only its SHA-256 is stored, so
a database leak does not reveal working links. A link pins the revision it was
made for, expires, and can be turned off. Deleting the room or the account
removes its links.
"""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from roomfit.db.models import Project, SceneRevision, ShareLink
from roomfit.db.repository import RevisionNotFound, lock_project
from roomfit.geometry import SceneDocument
from roomfit.geometry.upgrade import upgrade_document

MAX_ACTIVE_LINKS = 10


class ShareNotFound(Exception):
    """Unknown, expired or turned off: one answer for all, so tokens cannot be probed."""


class ShareLinkNotFound(Exception):
    """The owner asked about a link this room does not have."""


class TooManyShareLinks(Exception):
    pass


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(UTC)


def _active(project_id: uuid.UUID, now: datetime):  # type: ignore[no-untyped-def]
    return (
        (ShareLink.project_id == project_id)
        & ShareLink.revoked_at.is_(None)
        & (ShareLink.expires_at > now)
    )


def create(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    revision: int,
    days: int,
) -> tuple[ShareLink, str]:
    lock_project(db, owner_id, project_id)  # ownership, and one create at a time
    if db.get(SceneRevision, (project_id, revision)) is None:
        db.rollback()
        raise RevisionNotFound
    now = _now()
    active = db.scalar(select(func.count()).select_from(ShareLink).where(_active(project_id, now)))
    if (active or 0) >= MAX_ACTIVE_LINKS:
        db.rollback()
        raise TooManyShareLinks
    token = secrets.token_urlsafe(32)
    link = ShareLink(
        project_id=project_id,
        created_by=owner_id,
        token_hash=_digest(token),
        revision=revision,
        expires_at=now + timedelta(days=days),
    )
    db.add(link)
    db.commit()
    db.refresh(link)
    return link, token


def list_active(db: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> list[ShareLink]:
    lock_project(db, owner_id, project_id)
    links = list(
        db.scalars(
            select(ShareLink)
            .where(_active(project_id, _now()))
            .order_by(ShareLink.created_at.desc(), ShareLink.id)
        )
    )
    db.commit()
    return links


def revoke(db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, link_id: uuid.UUID) -> None:
    """Turning off an already-off link is not an error."""
    lock_project(db, owner_id, project_id)
    link = db.scalars(
        select(ShareLink).where(ShareLink.id == link_id, ShareLink.project_id == project_id)
    ).first()
    if link is None:
        db.rollback()
        raise ShareLinkNotFound
    if link.revoked_at is None:
        link.revoked_at = _now()
    db.commit()


def resolve(db: Session, token: str) -> tuple[str, ShareLink, SceneDocument]:
    """The room's name, the link and the pinned scene, or ShareNotFound."""
    row = db.execute(
        select(ShareLink, Project.name, SceneRevision.document)
        .join(Project, Project.id == ShareLink.project_id)
        .join(
            SceneRevision,
            (SceneRevision.project_id == ShareLink.project_id)
            & (SceneRevision.revision == ShareLink.revision),
        )
        .where(ShareLink.token_hash == _digest(token))
    ).first()
    if row is None:
        raise ShareNotFound
    link, name, document = row
    if link.revoked_at is not None or link.expires_at <= _now():
        raise ShareNotFound
    return name, link, SceneDocument.model_validate(upgrade_document(document))
