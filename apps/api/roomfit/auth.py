"""Who is making a request.

Every protected route depends on `current_user_id`. It trusts nothing from the
client except an opaque session cookie, which is looked up in the database.
"""

import uuid
from datetime import timedelta

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from roomfit.config import Settings
from roomfit.db import accounts
from roomfit.db.session import get_session


class NotSignedIn(Exception):
    pass


def session_cookie_name(settings: Settings) -> str:
    # The __Host- prefix makes browsers reject the cookie unless it is Secure,
    # host-only and path "/", so a sibling subdomain cannot plant one.
    return "__Host-roomfit_session" if settings.secure_cookies else "roomfit_session"


def login_cookie_name(settings: Settings) -> str:
    # The same protection: a planted sign-in attempt could put a visitor into an
    # attacker's account.
    return "__Host-roomfit_login" if settings.secure_cookies else "roomfit_login"


def current_user_id(request: Request, db: Session = Depends(get_session)) -> uuid.UUID:
    settings: Settings = request.app.state.settings
    token = request.cookies.get(session_cookie_name(settings))
    if not token or len(token) > 200:
        raise NotSignedIn
    user_id = accounts.session_user(db, token, timedelta(hours=settings.session_idle_hours))
    if user_id is None:
        raise NotSignedIn
    return user_id
