"""People in a room: invitation links, members and their roles, and comments.

The owner invites with a single-use link (only its SHA-256 is stored, like
share links). Accepting it makes the signed-in person a viewer or an editor.
Only the owner manages members and invitations; a member can leave.
"""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from roomfit.db.models import Identity, Project, ProjectInvite, ProjectMember, RoomComment
from roomfit.db.repository import ProjectNotFound, get_project, lock_project

MAX_OPEN_INVITES = 20
MAX_MEMBERS = 20
MAX_COMMENTS = 500
INVITE_DAYS = 7
RANK = {"viewer": 1, "editor": 2}


class InviteNotFound(Exception):
    """Unknown, used, expired or withdrawn: one answer for all."""


class TooManyInvites(Exception):
    pass


class MemberNotFound(Exception):
    pass


class OwnRoom(Exception):
    """The owner tried to join their own room."""


class CommentNotFound(Exception):
    pass


class TooManyMembers(Exception):
    pass


class TooManyComments(Exception):
    pass


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(UTC)


def _open(now: datetime):  # type: ignore[no-untyped-def]
    return (
        ProjectInvite.used_at.is_(None)
        & ProjectInvite.revoked_at.is_(None)
        & (ProjectInvite.expires_at > now)
    )


def email_of(db: Session, user_id: uuid.UUID | None) -> str | None:
    if user_id is None:
        return None
    return db.scalar(select(Identity.email).where(Identity.user_id == user_id).limit(1))


# ---------------------------------------------------------------- invitations


def create_invite(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, role: str
) -> tuple[ProjectInvite, str]:
    lock_project(db, owner_id, project_id)  # owner only, one at a time
    now = _now()
    count = db.scalar(
        select(func.count()).where(ProjectInvite.project_id == project_id, _open(now))
    )
    if (count or 0) >= MAX_OPEN_INVITES:
        db.rollback()
        raise TooManyInvites
    token = secrets.token_urlsafe(32)
    invite = ProjectInvite(
        id=uuid.uuid4(),
        project_id=project_id,
        created_by=owner_id,
        token_hash=_digest(token),
        role=role,
        expires_at=now + timedelta(days=INVITE_DAYS),
    )
    db.add(invite)
    db.commit()
    db.refresh(invite)
    return invite, token


def open_invites(db: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> list[ProjectInvite]:
    get_project(db, owner_id, project_id)
    return list(
        db.scalars(
            select(ProjectInvite)
            .where(ProjectInvite.project_id == project_id, _open(_now()))
            .order_by(ProjectInvite.created_at.desc())
        )
    )


def revoke_invite(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, invite_id: uuid.UUID
) -> None:
    lock_project(db, owner_id, project_id)
    invite = db.scalar(
        select(ProjectInvite).where(
            ProjectInvite.id == invite_id, ProjectInvite.project_id == project_id
        )
    )
    if invite is None:
        db.rollback()
        raise InviteNotFound
    invite.revoked_at = invite.revoked_at or _now()
    db.commit()


def find_invite(db: Session, token: str) -> tuple[ProjectInvite, Project]:
    row = db.execute(
        select(ProjectInvite, Project)
        .join(Project, Project.id == ProjectInvite.project_id)
        .where(ProjectInvite.token_hash == _digest(token), _open(_now()))
    ).first()
    if row is None:
        raise InviteNotFound
    return row[0], row[1]


def accept_invite(db: Session, user_id: uuid.UUID, token: str) -> Project:
    invite, project = find_invite(db, token)
    # Lock the invitation so it is used once, even by two clicks at once.
    locked = db.scalar(
        select(ProjectInvite).where(ProjectInvite.id == invite.id, _open(_now())).with_for_update()
    )
    if locked is None:
        db.rollback()
        raise InviteNotFound
    if project.owner_id == user_id:
        db.rollback()
        raise OwnRoom
    member = db.get(ProjectMember, (project.id, user_id))
    if member is None:
        count = db.scalar(select(func.count()).where(ProjectMember.project_id == project.id))
        if (count or 0) >= MAX_MEMBERS:
            db.rollback()
            raise TooManyMembers
        db.add(ProjectMember(project_id=project.id, user_id=user_id, role=locked.role))
    elif RANK[locked.role] > RANK[member.role]:
        # An invitation never lowers what someone already has.
        member.role = locked.role
    locked.used_at = _now()
    locked.used_by = user_id
    db.commit()
    return project


# ---------------------------------------------------------------- members


def list_members(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID
) -> list[tuple[ProjectMember, str | None]]:
    get_project(db, owner_id, project_id)
    members = db.scalars(
        select(ProjectMember)
        .where(ProjectMember.project_id == project_id)
        .order_by(ProjectMember.created_at)
    )
    return [(m, email_of(db, m.user_id)) for m in members]


def set_role(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, user_id: uuid.UUID, role: str
) -> ProjectMember:
    lock_project(db, owner_id, project_id)
    member = db.get(ProjectMember, (project_id, user_id))
    if member is None:
        db.rollback()
        raise MemberNotFound
    member.role = role
    db.commit()
    return member


def remove_member(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, user_id: uuid.UUID
) -> None:
    lock_project(db, owner_id, project_id)
    removed = db.execute(
        delete(ProjectMember).where(
            ProjectMember.project_id == project_id, ProjectMember.user_id == user_id
        )
    ).rowcount  # type: ignore[attr-defined]
    if not removed:
        db.rollback()
        raise MemberNotFound
    db.commit()


def leave(db: Session, user_id: uuid.UUID, project_id: uuid.UUID) -> None:
    removed = db.execute(
        delete(ProjectMember).where(
            ProjectMember.project_id == project_id, ProjectMember.user_id == user_id
        )
    ).rowcount  # type: ignore[attr-defined]
    if not removed:
        db.rollback()
        raise ProjectNotFound
    db.commit()


# ---------------------------------------------------------------- comments


def list_comments(
    db: Session, user_id: uuid.UUID, project_id: uuid.UUID
) -> list[tuple[RoomComment, str | None]]:
    get_project(db, user_id, project_id, "view")
    comments = db.scalars(
        select(RoomComment)
        .where(RoomComment.project_id == project_id)
        .order_by(RoomComment.created_at, RoomComment.id)
    )
    return [(c, email_of(db, c.author_id)) for c in comments]


def add_comment(db: Session, user_id: uuid.UUID, project_id: uuid.UUID, body: str) -> RoomComment:
    lock_project(db, user_id, project_id, "view")
    count = db.scalar(select(func.count()).where(RoomComment.project_id == project_id))
    if (count or 0) >= MAX_COMMENTS:
        db.rollback()
        raise TooManyComments
    comment = RoomComment(id=uuid.uuid4(), project_id=project_id, author_id=user_id, body=body)
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment


def _own_comment(
    db: Session, user_id: uuid.UUID, project_id: uuid.UUID, comment_id: uuid.UUID
) -> RoomComment:
    """The comment's author or the room's owner may change it."""
    project, _ = get_project(db, user_id, project_id, "view")
    comment = db.scalar(
        select(RoomComment).where(
            RoomComment.id == comment_id, RoomComment.project_id == project_id
        )
    )
    if comment is None or (comment.author_id != user_id and project.owner_id != user_id):
        raise CommentNotFound
    return comment


def resolve_comment(
    db: Session, user_id: uuid.UUID, project_id: uuid.UUID, comment_id: uuid.UUID, done: bool
) -> RoomComment:
    comment = _own_comment(db, user_id, project_id, comment_id)
    comment.resolved_at = (comment.resolved_at or _now()) if done else None
    db.commit()
    db.refresh(comment)
    return comment


def delete_comment(
    db: Session, user_id: uuid.UUID, project_id: uuid.UUID, comment_id: uuid.UUID
) -> None:
    comment = _own_comment(db, user_id, project_id, comment_id)
    db.delete(comment)
    db.commit()
