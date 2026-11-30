"""DEVELOPMENT-ONLY identity. This is not authentication.

Every request is the same local user. The app factory refuses to start with
ROOMFIT_ENV=production while this is the only implementation. Routes depend on
`current_user_id`, so real token verification replaces this one function.
"""

import uuid

from fastapi import Depends
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from roomfit.db.models import User
from roomfit.db.session import get_session

DEV_USER_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")


def current_user_id(session: Session = Depends(get_session)) -> uuid.UUID:
    ensure_user(session, DEV_USER_ID)
    return DEV_USER_ID


def ensure_user(session: Session, user_id: uuid.UUID) -> None:
    session.execute(insert(User).values(id=user_id).on_conflict_do_nothing())
    session.commit()
