"""People in a room: invitations, members, leaving, and comments."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy.orm import Session

from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.db import members
from roomfit.db.session import get_session

room_router = APIRouter(prefix="/api/v1/projects/{project_id}")
invite_router = APIRouter(prefix="/api/v1/invites")

ERRORS: dict[int | str, dict[str, Any]] = (
    UNAUTHORIZED | NOT_FOUND | {409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}}
)
INVITE_TOKEN = r"^[A-Za-z0-9_-]{20,100}$"
Role = Literal["viewer", "editor"]


class CreateInvite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # A viewer can look and comment; an editor can also change the room.
    role: Role


class InviteSummary(BaseModel):
    id: uuid.UUID
    role: Role
    created_at: datetime
    expires_at: datetime


class CreatedInvite(InviteSummary):
    # Shown once; only its hash is stored.
    token: str


class InviteInfo(BaseModel):
    """What someone opening an invitation sees before accepting."""

    room_name: str
    role: Role
    invited_by: str | None
    expires_at: datetime


class Accepted(BaseModel):
    project_id: uuid.UUID


class Member(BaseModel):
    user_id: uuid.UUID
    email: str | None
    role: Role
    joined_at: datetime


class SetRole(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Role


class CommentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class Resolve(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resolved: bool


class Comment(BaseModel):
    id: uuid.UUID
    body: str
    # Empty when the author has since deleted their account.
    author: str | None
    mine: bool
    created_at: datetime
    resolved: bool


def _invite(invite: Any) -> InviteSummary:
    return InviteSummary(
        id=invite.id, role=invite.role, created_at=invite.created_at, expires_at=invite.expires_at
    )


# ---------------------------------------------------------------- owner: invitations


@room_router.post("/invites", operation_id="createInvite", status_code=201, responses=ERRORS)
def create_invite(
    project_id: uuid.UUID,
    body: CreateInvite,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> CreatedInvite:
    invite, token = members.create_invite(db, user, project_id, body.role)
    return CreatedInvite(**_invite(invite).model_dump(), token=token)


@room_router.get("/invites", operation_id="listInvites", responses=UNAUTHORIZED | NOT_FOUND)
def list_invites(
    project_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[InviteSummary]:
    return [_invite(i) for i in members.open_invites(db, user, project_id)]


@room_router.delete(
    "/invites/{invite_id}", operation_id="revokeInvite", status_code=204, responses=ERRORS
)
def revoke_invite(
    project_id: uuid.UUID,
    invite_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    members.revoke_invite(db, user, project_id, invite_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- owner: members


@room_router.get("/members", operation_id="listMembers", responses=UNAUTHORIZED | NOT_FOUND)
def list_members(
    project_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[Member]:
    return [
        Member(user_id=m.user_id, email=email, role=m.role, joined_at=m.created_at)
        for m, email in members.list_members(db, user, project_id)
    ]


@room_router.put("/members/{member_id}", operation_id="setMemberRole", responses=ERRORS)
def set_member_role(
    project_id: uuid.UUID,
    member_id: uuid.UUID,
    body: SetRole,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    members.set_role(db, user, project_id, member_id, body.role)
    return Response(status_code=204)


@room_router.delete(
    "/members/{member_id}", operation_id="removeMember", status_code=204, responses=ERRORS
)
def remove_member(
    project_id: uuid.UUID,
    member_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    members.remove_member(db, user, project_id, member_id)
    return Response(status_code=204)


@room_router.delete(
    "/membership", operation_id="leaveRoom", status_code=204, responses=UNAUTHORIZED | NOT_FOUND
)
def leave_room(
    project_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    """Leave a room you were invited into. The owner can't leave their own room."""
    members.leave(db, user, project_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- comments (anyone in the room)


@room_router.get("/comments", operation_id="listComments", responses=UNAUTHORIZED | NOT_FOUND)
def list_comments(
    project_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[Comment]:
    return [
        Comment(
            id=c.id,
            body=c.body,
            author=email,
            mine=c.author_id == user,
            created_at=c.created_at,
            resolved=c.resolved_at is not None,
        )
        for c, email in members.list_comments(db, user, project_id)
    ]


@room_router.post("/comments", operation_id="addComment", status_code=201, responses=ERRORS)
def add_comment(
    project_id: uuid.UUID,
    body: CommentIn,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Comment:
    c = members.add_comment(db, user, project_id, body.body)
    return Comment(
        id=c.id,
        body=c.body,
        author=members.email_of(db, user),
        mine=True,
        created_at=c.created_at,
        resolved=False,
    )


@room_router.put("/comments/{comment_id}", operation_id="resolveComment", responses=ERRORS)
def resolve_comment(
    project_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: Resolve,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    members.resolve_comment(db, user, project_id, comment_id, body.resolved)
    return Response(status_code=204)


@room_router.delete(
    "/comments/{comment_id}", operation_id="deleteComment", status_code=204, responses=ERRORS
)
def delete_comment(
    project_id: uuid.UUID,
    comment_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    members.delete_comment(db, user, project_id, comment_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- invitees


InviteToken = Annotated[str, Path(pattern=INVITE_TOKEN)]


@invite_router.get("/{token}", operation_id="getInvite", responses=UNAUTHORIZED | NOT_FOUND)
def get_invite(
    token: InviteToken,
    db: Session = Depends(get_session),
    _user: uuid.UUID = Depends(current_user_id),
) -> InviteInfo:
    invite, project = members.find_invite(db, token)
    return InviteInfo(
        room_name=project.name,
        role=invite.role,
        invited_by=members.email_of(db, invite.created_by),
        expires_at=invite.expires_at,
    )


@invite_router.post("/{token}/accept", operation_id="acceptInvite", responses=ERRORS)
def accept_invite(
    token: InviteToken,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Accepted:
    project = members.accept_invite(db, user, token)
    return Accepted(project_id=project.id)
