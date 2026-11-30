import logging

import httpx2
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from roomfit.api import auth_routes
from roomfit.api.limits import BodyLimitMiddleware
from roomfit.api.routes import router
from roomfit.api.security import RedactAuthQuery, SameOriginMiddleware
from roomfit.auth import NotSignedIn
from roomfit.config import Settings, get_settings, production_problems, serves_the_public
from roomfit.db import repository
from roomfit.db.session import make_engine, make_session_factory
from roomfit.oidc import OIDCClient

logger = logging.getLogger("roomfit")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    public = serves_the_public(settings)
    if public:
        problems = production_problems(settings)
        if problems:
            raise RuntimeError("Unsafe production settings:\n- " + "\n- ".join(problems))

    # Interactive API docs are a development aid only.
    docs = not public
    app = FastAPI(
        title="RoomFit API",
        version="0.2.0",
        docs_url="/docs" if docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.state.settings = settings
    app.state.engine = make_engine(settings.database_url)
    app.state.session_factory = make_session_factory(app.state.engine)
    app.state.oidc = OIDCClient(
        settings.oidc_issuer,
        settings.oidc_client_id,
        settings.oidc_client_secret.get_secret_value(),
        httpx2.Client(timeout=10, follow_redirects=False),
    )
    access_log = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, RedactAuthQuery) for f in access_log.filters):
        access_log.addFilter(RedactAuthQuery())
    # Added last runs first: host check, then origin check, then the body limit.
    app.add_middleware(BodyLimitMiddleware, max_bytes=settings.max_request_bytes)
    app.add_middleware(SameOriginMiddleware, origin=settings.public_origin)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts)
    app.include_router(router)
    app.include_router(auth_routes.router)
    _add_error_handlers(app)
    return app


def _error(status: int, code: str, message: str, **extra: object) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message, **extra}}, status_code=status)


def _add_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Field path and reason only; submitted values are not echoed back.
        problems = []
        for error in exc.errors()[:5]:
            where = ".".join(str(part) for part in error["loc"] if part != "body")
            reason = error["msg"].removeprefix("Value error, ")
            problems.append(f"{where}: {reason}" if where else reason)
        return _error(422, "invalid_request", "; ".join(problems))

    @app.exception_handler(NotSignedIn)
    async def not_signed_in(_: Request, __: NotSignedIn) -> JSONResponse:
        return _error(401, "not_signed_in", "Sign in to continue.")

    @app.exception_handler(repository.ProjectNotFound)
    async def not_found(_: Request, __: repository.ProjectNotFound) -> JSONResponse:
        return _error(404, "project_not_found", "That room does not exist.")

    @app.exception_handler(repository.StaleRevision)
    async def stale(_: Request, exc: repository.StaleRevision) -> JSONResponse:
        return _error(
            409,
            "stale_revision",
            "This room was saved somewhere else since you opened it. Nothing was overwritten.",
            current_revision=exc.current_revision,
        )

    @app.exception_handler(repository.ProjectLimitReached)
    async def too_many(_: Request, __: repository.ProjectLimitReached) -> JSONResponse:
        return _error(409, "project_limit", "You have reached the limit on saved rooms.")

    @app.exception_handler(OperationalError)
    async def database_down(_: Request, exc: OperationalError) -> JSONResponse:
        logger.error("database unavailable: %s", type(exc.orig).__name__)
        return _error(503, "database_unavailable", "The database is not reachable.")
