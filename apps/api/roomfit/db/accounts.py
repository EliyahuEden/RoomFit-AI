"""Users, their sign-in identities, sessions, and account deletion."""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from roomfit.assets.jobs import schedule_files_of
from roomfit.db.models import FurnitureAsset, Identity, Photo, User, UserSession
from roomfit.photos.cleanup import schedule_file_deletion

# Writing "last seen" on every request would be a write per read.
TOUCH_INTERVAL = timedelta(minutes=5)


def user_for_identity(db: Session, issuer: str, subject: str, email: str | None) -> uuid.UUID:
    """Find or create the user for a verified (issuer, subject) pair.

    Email is never used to match accounts: a provider may reuse or not verify an
    address, and matching on it would hand one person another's rooms.
    """
    query = select(Identity).where(Identity.issuer == issuer, Identity.subject == subject)
    identity = db.scalar(query)
    if identity is None:
        user_id = uuid.uuid4()
        try:
            db.add(User(id=user_id))
            db.flush()
            db.add(Identity(user_id=user_id, issuer=issuer, subject=subject, email=email))
            db.commit()
            return user_id
        except IntegrityError:
            # Another sign-in for the same person won the race.
            db.rollback()
            identity = db.scalars(query).one()
    identity.email = email
    db.commit()
    return identity.user_id


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Session, user_id: uuid.UUID, lifetime: timedelta) -> str:
    """Return the new token. Only its hash is stored."""
    now = datetime.now(UTC)
    db.execute(
        delete(UserSession).where(UserSession.user_id == user_id, UserSession.expires_at <= now)
    )
    token = secrets.token_urlsafe(32)
    db.add(
        UserSession(
            token_hash=_digest(token),
            user_id=user_id,
            created_at=now,
            last_seen_at=now,
            expires_at=now + lifetime,
        )
    )
    db.commit()
    return token


def session_user(db: Session, token: str, idle_limit: timedelta) -> uuid.UUID | None:
    row = db.get(UserSession, _digest(token))
    if row is None:
        return None
    now = datetime.now(UTC)
    if row.expires_at <= now or now - row.last_seen_at >= idle_limit:
        db.delete(row)
        db.commit()
        return None
    user_id = row.user_id
    if now - row.last_seen_at >= TOUCH_INTERVAL:
        row.last_seen_at = now
    db.commit()
    return user_id


def revoke_session(db: Session, token: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == _digest(token)))
    db.commit()


def email_of(db: Session, user_id: uuid.UUID) -> str | None:
    return db.scalar(select(Identity.email).where(Identity.user_id == user_id).limit(1))


def delete_account(db: Session, user_id: uuid.UUID) -> None:
    """Hard delete. Identities, sessions, rooms, revisions and photos cascade from the user."""
    schedule_file_deletion(db, Photo.owner_id == user_id)
    schedule_files_of(db, FurnitureAsset.owner_id == user_id)
    db.execute(delete(User).where(User.id == user_id))
    db.commit()
