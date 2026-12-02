"""Sign in, sign out, who am I, and delete my account."""

import base64
import json
import logging
import secrets
import uuid
from datetime import timedelta
from typing import Any, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id, login_cookie_name, session_cookie_name
from roomfit.config import Settings
from roomfit.db import accounts
from roomfit.db.session import get_session
from roomfit.oidc import OIDCClient, OIDCError, ProviderUnavailable, new_secret

logger = logging.getLogger("roomfit.auth")
router = APIRouter(prefix="/api")

LOGIN_SECONDS = 600
CALLBACK_PATH = "/api/auth/callback"
UNAUTHORIZED: dict[int | str, dict[str, Any]] = {401: {"model": ErrorResponse}}


class Me(BaseModel):
    # Shown on the Account page; the operator lists it to grant the admin view.
    id: uuid.UUID
    email: str | None
    # Whether this account can open the admin view.
    is_admin: bool


class SignedOut(BaseModel):
    # Set when the provider offers its own sign-out; the browser should go there.
    provider_logout_url: str | None


class DeleteAccountRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirm: Literal["delete my account"]


def safe_return_path(value: str | None) -> str:
    """Only a path on our own site, so sign-in cannot be used as an open redirect."""
    if not value or len(value) > 500 or not value.startswith("/"):
        return "/"
    # Browsers treat "//host" and "/\host" as another site, and ignore some
    # control characters while parsing.
    if value.startswith("//") or "\\" in value or any(ord(c) < 33 or ord(c) > 126 for c in value):
        return "/"
    parts = urlsplit(value)
    if parts.scheme or parts.netloc:
        return "/"
    return value


def _clear_login_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        login_cookie_name(settings),
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.secure_cookies,
    )


def _redirect(settings: Settings, path: str, status: int = 303) -> RedirectResponse:
    return RedirectResponse(settings.public_origin + path, status_code=status)


def _pack(data: dict[str, str]) -> str:
    return base64.urlsafe_b64encode(json.dumps(data).encode()).decode()


def _unpack(value: str | None) -> dict[str, str] | None:
    if not value or len(value) > 2000:
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(value.encode()))
    except (ValueError, UnicodeDecodeError):
        return None
    wanted = {"state", "nonce", "verifier", "return_to"}
    if not isinstance(data, dict) or not wanted <= data.keys():
        return None
    return data if all(isinstance(data[key], str) for key in wanted) else None


@router.get("/auth/login", include_in_schema=False)
def login(request: Request, return_to: str | None = None) -> RedirectResponse:
    settings: Settings = request.app.state.settings
    oidc: OIDCClient = request.app.state.oidc
    flow = {
        "state": new_secret(),
        "nonce": new_secret(),
        "verifier": new_secret(),
        "return_to": safe_return_path(return_to),
    }
    try:
        url = oidc.authorization_url(
            settings.public_origin + CALLBACK_PATH,
            flow["state"],
            flow["nonce"],
            flow["verifier"],
        )
    except OIDCError as error:
        logger.error("sign-in could not start: %s", error)
        return _redirect(settings, "/?signin=unavailable")
    response = RedirectResponse(url, status_code=302)
    # Ties the callback to this browser, so nobody can be signed in as someone else
    # by following a crafted link. Lax lets it return with the provider's redirect.
    response.set_cookie(
        login_cookie_name(settings),
        _pack(flow),
        max_age=LOGIN_SECONDS,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.secure_cookies,
    )
    return response


@router.get("/auth/callback", include_in_schema=False)
def callback(
    request: Request,
    db: Session = Depends(get_session),
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    settings: Settings = request.app.state.settings
    oidc: OIDCClient = request.app.state.oidc
    flow = _unpack(request.cookies.get(login_cookie_name(settings)))

    def failed(reason: str, outcome: str = "failed") -> RedirectResponse:
        logger.warning("sign-in failed: %s", reason)
        response = _redirect(settings, f"/?signin={outcome}")
        _clear_login_cookie(response, settings)
        return response

    if flow is None:
        return failed("no matching sign-in attempt in this browser")
    if not state or not secrets.compare_digest(state.encode(), flow["state"].encode()):
        return failed("state mismatch")
    if error or not code:
        return failed("the provider did not return a code")
    try:
        token = oidc.exchange_code(code, settings.public_origin + CALLBACK_PATH, flow["verifier"])
        claims = oidc.verify_id_token(token, flow["nonce"])
    except ProviderUnavailable as problem:
        return failed(str(problem), "unavailable")
    except OIDCError as problem:
        return failed(str(problem))

    user_id = accounts.user_for_identity(db, oidc.issuer, claims.subject, claims.email)
    cookie = session_cookie_name(settings)
    previous = request.cookies.get(cookie)
    if previous:
        accounts.revoke_session(db, previous)
    lifetime = timedelta(hours=settings.session_lifetime_hours)
    session_token = accounts.create_session(db, user_id, lifetime)

    response = _redirect(settings, safe_return_path(flow["return_to"]))
    _clear_login_cookie(response, settings)
    response.set_cookie(
        cookie,
        session_token,
        max_age=int(lifetime.total_seconds()),
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.secure_cookies,
    )
    return response


@router.get("/auth/me", operation_id="me", responses=UNAUTHORIZED)
def me(
    request: Request, db: Session = Depends(get_session), user: uuid.UUID = Depends(current_user_id)
) -> Me:
    settings: Settings = request.app.state.settings
    return Me(id=user, email=accounts.email_of(db, user), is_admin=user in settings.admin_user_ids)


def _clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        session_cookie_name(settings),
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.secure_cookies,
    )


@router.post("/auth/logout", operation_id="logout")
def logout(request: Request, response: Response, db: Session = Depends(get_session)) -> SignedOut:
    # Deliberately works without a valid session: signing out must always succeed.
    settings: Settings = request.app.state.settings
    token = request.cookies.get(session_cookie_name(settings))
    if token:
        accounts.revoke_session(db, token)
    _clear_session_cookie(response, settings)
    oidc: OIDCClient = request.app.state.oidc
    return SignedOut(provider_logout_url=oidc.end_session_url(settings.public_origin + "/"))


@router.delete("/v1/account", operation_id="deleteAccount", status_code=204, responses=UNAUTHORIZED)
def delete_account(
    _body: DeleteAccountRequest,
    request: Request,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    accounts.delete_account(db, user)
    response = Response(status_code=204)
    _clear_session_cookie(response, request.app.state.settings)
    return response
