import logging
import threading
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager

import httpx2
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from roomfit.agent.factory import build_provider, why_disabled
from roomfit.api import (
    account_routes,
    admin_routes,
    asset_routes,
    assistant_routes,
    auth_routes,
    catalog_routes,
    layout_routes,
    library_routes,
    member_routes,
    photo_routes,
    proposal_routes,
    roomscan_routes,
    share_routes,
    surface_routes,
)
from roomfit.api.limits import BodyLimitMiddleware
from roomfit.api.ratelimit import RateLimiter, RateLimitMiddleware
from roomfit.api.routes import router
from roomfit.api.security import RedactAuthQuery, SameOriginMiddleware, TrustedHostExceptHealth
from roomfit.assets.glb import UnusableModel
from roomfit.auth import NotSignedIn
from roomfit.config import Settings, get_settings, production_problems, serves_the_public
from roomfit.db import (
    agent_runs,
    assets,
    budget,
    error_events,
    library,
    members,
    photos,
    proposals,
    repository,
    share_links,
    surfaces,
)
from roomfit.db.session import make_engine, make_session_factory
from roomfit.jobs.worker import all_handlers, build_store, work
from roomfit.oidc import OIDCClient
from roomfit.photos.surface import UnusablePatch
from roomfit.proposals.operations import InvalidOperation
from roomfit.roomscan import service as roomscan
from roomfit.roomscan.providers import SuggestionFailed
from roomfit.storage import StorageError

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

    @asynccontextmanager
    async def lifespan(running: FastAPI) -> AsyncIterator[None]:
        stop = threading.Event()
        worker = None
        if settings.jobs_in_process:
            worker = threading.Thread(
                target=work,
                args=(
                    running.state.session_factory,
                    all_handlers(
                        running.state.session_factory, running.state.object_store, settings
                    ),
                    stop,
                ),
                name="jobs",
                daemon=True,
            )
            worker.start()
        yield
        stop.set()
        if worker is not None:
            worker.join(timeout=10)
        running.state.agent_executor.shutdown(wait=False, cancel_futures=True)
        running.state.object_store.close()

    app = FastAPI(
        lifespan=lifespan,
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
    app.state.model_provider = build_provider(settings)
    if app.state.model_provider is None:
        logger.info("assistant disabled: %s", why_disabled(settings))
    app.state.object_store = build_store(settings)
    if not public:
        # Production buckets are made by hand; locally it is made on first start.
        try:
            app.state.object_store.create_bucket()
        except StorageError as error:
            logger.warning("photo storage unavailable, uploads will fail: %s", error)
    app.state.agent_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="assistant")
    access_log = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, RedactAuthQuery) for f in access_log.filters):
        access_log.addFilter(RedactAuthQuery())
    # Added last runs first: host check, rate limit, origin check, then the body limit.
    app.add_middleware(
        BodyLimitMiddleware,
        max_bytes=settings.max_request_bytes,
        larger={
            photo_routes.UPLOAD_PATH: settings.max_photo_bytes,
            library_routes.UPLOAD_PATH: settings.max_photo_bytes,
            asset_routes.UPLOAD_PATH: settings.max_model_bytes,
        },
    )
    app.add_middleware(SameOriginMiddleware, origin=settings.public_origin)
    app.state.rate_limiter = RateLimiter()
    if settings.rate_limits:
        app.add_middleware(
            RateLimitMiddleware,
            limiter=app.state.rate_limiter,
            proxy_secret=settings.proxy_secret.get_secret_value(),
        )
    app.add_middleware(TrustedHostExceptHealth, allowed_hosts=settings.allowed_hosts)
    app.include_router(router)
    app.include_router(auth_routes.router)
    app.include_router(proposal_routes.router)
    app.include_router(assistant_routes.router)
    app.include_router(layout_routes.router)
    app.include_router(catalog_routes.router)
    app.include_router(share_routes.owner_router)
    app.include_router(share_routes.public_router)
    app.include_router(photo_routes.router)
    app.include_router(surface_routes.router)
    app.include_router(roomscan_routes.router)
    app.include_router(library_routes.router)
    app.include_router(asset_routes.router)
    app.include_router(account_routes.router)
    app.include_router(admin_routes.router)
    app.include_router(member_routes.room_router)
    app.include_router(member_routes.invite_router)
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

    @app.exception_handler(repository.RevisionNotFound)
    async def no_revision(_: Request, __: repository.RevisionNotFound) -> JSONResponse:
        return _error(404, "revision_not_found", "That version of the room does not exist.")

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

    @app.exception_handler(InvalidOperation)
    async def bad_operation(_: Request, exc: InvalidOperation) -> JSONResponse:
        return _error(422, "invalid_operation", str(exc))

    @app.exception_handler(proposals.ProposalNotFound)
    async def no_proposal(_: Request, __: proposals.ProposalNotFound) -> JSONResponse:
        return _error(404, "proposal_not_found", "That suggestion does not exist.")

    @app.exception_handler(proposals.ProposalStale)
    async def stale_proposal(_: Request, exc: proposals.ProposalStale) -> JSONResponse:
        return _error(
            409,
            "proposal_stale",
            "The room has changed since this suggestion was made. Nothing was changed.",
            current_revision=exc.current_revision,
        )

    @app.exception_handler(proposals.ProposalClosed)
    async def closed(_: Request, __: proposals.ProposalClosed) -> JSONResponse:
        return _error(409, "proposal_closed", "This suggestion has already been decided.")

    @app.exception_handler(proposals.HasConflicts)
    async def conflicts(_: Request, exc: proposals.HasConflicts) -> JSONResponse:
        noun = "conflict" if exc.count == 1 else "conflicts"
        return _error(
            409,
            "has_conflicts",
            f"The result would still have {exc.count} {noun}. Accept that to apply it.",
        )

    @app.exception_handler(proposals.IsDisruptive)
    async def disruptive(_: Request, exc: proposals.IsDisruptive) -> JSONResponse:
        return _error(
            409,
            "is_disruptive",
            f"This rearranges the room: {exc.count} pieces you placed would move. "
            "Confirm that to apply it.",
        )

    @app.exception_handler(proposals.UndoUnavailable)
    async def no_undo(_: Request, __: proposals.UndoUnavailable) -> JSONResponse:
        return _error(
            409,
            "undo_unavailable",
            "The room has been saved since this change, so undoing it would lose that work.",
        )

    @app.exception_handler(proposals.TooManyProposals)
    async def too_many_proposals(_: Request, __: proposals.TooManyProposals) -> JSONResponse:
        return _error(409, "proposal_limit", "This room has too many suggestions waiting.")

    @app.exception_handler(assistant_routes.AssistantDisabled)
    async def disabled(_: Request, __: assistant_routes.AssistantDisabled) -> JSONResponse:
        return _error(409, "assistant_disabled", "The assistant is not enabled on this server.")

    @app.exception_handler(agent_runs.RunNotFound)
    async def no_run(_: Request, __: agent_runs.RunNotFound) -> JSONResponse:
        return _error(404, "run_not_found", "That assistant request does not exist.")

    @app.exception_handler(agent_runs.RunAlreadyActive)
    async def busy(_: Request, __: agent_runs.RunAlreadyActive) -> JSONResponse:
        return _error(409, "run_active", "The assistant is already working on a request.")

    @app.exception_handler(budget.QuotaExceeded)
    async def over_quota(_: Request, __: budget.QuotaExceeded) -> JSONResponse:
        return _error(
            429,
            "quota_exceeded",
            "You've reached today's assistant limit. It resets at midnight UTC.",
        )

    @app.exception_handler(layout_routes.LayoutBusy)
    async def layout_busy(_: Request, __: layout_routes.LayoutBusy) -> JSONResponse:
        return _error(429, "layout_busy", "Layout options are already being worked out.")

    @app.exception_handler(library.LibraryItemNotFound)
    async def no_library_item(_: Request, __: library.LibraryItemNotFound) -> JSONResponse:
        return _error(404, "library_item_not_found", "That saved piece does not exist.")

    @app.exception_handler(library.LibraryFull)
    async def library_full(_: Request, __: library.LibraryFull) -> JSONResponse:
        return _error(409, "library_limit", "Your furniture library is full.")

    @app.exception_handler(assets.AssetNotFound)
    async def no_model(_: Request, __: assets.AssetNotFound) -> JSONResponse:
        return _error(404, "model_not_found", "That piece has no 3D model.")

    @app.exception_handler(assets.AssetNotReady)
    async def model_not_ready(_: Request, __: assets.AssetNotReady) -> JSONResponse:
        return _error(409, "model_not_ready", "This 3D model isn't ready.")

    @app.exception_handler(assets.NoPhoto)
    async def model_needs_photo(_: Request, __: assets.NoPhoto) -> JSONResponse:
        return _error(409, "photo_needed", "Add a photo of the piece first.")

    @app.exception_handler(assets.OverCap)
    async def model_over_cap(_: Request, error: assets.OverCap) -> JSONResponse:
        return _error(429, "model_limit", error.message)

    @app.exception_handler(asset_routes.GenerationOff)
    async def generation_off(_: Request, error: asset_routes.GenerationOff) -> JSONResponse:
        return _error(409, "generation_off", error.reason)

    @app.exception_handler(UnusableModel)
    async def bad_model(_: Request, error: UnusableModel) -> JSONResponse:
        return _error(422, "unusable_model", str(error))

    @app.exception_handler(asset_routes.ModelTooLarge)
    async def big_model(_: Request, __: asset_routes.ModelTooLarge) -> JSONResponse:
        return _error(413, "body_too_large", "The model file is too large.")

    @app.exception_handler(asset_routes.NotAModel)
    async def not_a_model(_: Request, __: asset_routes.NotAModel) -> JSONResponse:
        return _error(415, "unsupported_model", "Upload a .glb file.")

    @app.exception_handler(photos.PhotoNotFound)
    async def no_photo(_: Request, __: photos.PhotoNotFound) -> JSONResponse:
        return _error(404, "photo_not_found", "That photo does not exist.")

    @app.exception_handler(surfaces.SurfaceNotFound)
    async def no_surface(_: Request, __: surfaces.SurfaceNotFound) -> JSONResponse:
        return _error(404, "surface_not_found", "That surface does not exist.")

    @app.exception_handler(surfaces.SurfaceLimitReached)
    async def too_many_surfaces(_: Request, __: surfaces.SurfaceLimitReached) -> JSONResponse:
        return _error(409, "surface_limit", "This room has as many surfaces as it can hold.")

    @app.exception_handler(surfaces.PhotoNotReadyForSurface)
    async def surface_photo_not_ready(
        _: Request, __: surfaces.PhotoNotReadyForSurface
    ) -> JSONResponse:
        return _error(409, "photo_not_ready", "This photo is still being prepared.")

    @app.exception_handler(roomscan_routes.SuggestionsOff)
    async def suggestions_off(_: Request, error: roomscan_routes.SuggestionsOff) -> JSONResponse:
        return _error(409, "suggestions_off", error.reason)

    @app.exception_handler(roomscan.SuggestionLimit)
    async def suggestion_limit(_: Request, error: roomscan.SuggestionLimit) -> JSONResponse:
        return _error(429, "suggestion_limit", str(error))

    @app.exception_handler(roomscan.NotEnoughPhotos)
    async def suggestion_photos(_: Request, error: roomscan.NotEnoughPhotos) -> JSONResponse:
        return _error(422, "suggestion_photos", str(error))

    @app.exception_handler(SuggestionFailed)
    async def suggestion_failed(_: Request, error: SuggestionFailed) -> JSONResponse:
        return _error(502, "suggestion_failed", str(error))

    @app.exception_handler(UnusablePatch)
    async def bad_patch(_: Request, error: UnusablePatch) -> JSONResponse:
        return _error(422, "unusable_patch", str(error))

    @app.exception_handler(photos.PhotoLimitReached)
    async def too_many_photos(_: Request, __: photos.PhotoLimitReached) -> JSONResponse:
        return _error(409, "photo_limit", "This room has as many photos as it can hold.")

    @app.exception_handler(photo_routes.UnsupportedPhoto)
    async def bad_photo(_: Request, __: photo_routes.UnsupportedPhoto) -> JSONResponse:
        return _error(415, "unsupported_photo", "Use a JPEG, PNG or WebP photo.")

    @app.exception_handler(photo_routes.PhotoTooLarge)
    async def big_photo(_: Request, __: photo_routes.PhotoTooLarge) -> JSONResponse:
        return _error(413, "body_too_large", "The request is too large.")

    @app.exception_handler(photo_routes.PhotoNotReady)
    async def not_ready(_: Request, __: photo_routes.PhotoNotReady) -> JSONResponse:
        return _error(409, "photo_not_ready", "This photo is still being prepared.")

    @app.exception_handler(photo_routes.StorageUnavailable)
    async def no_storage(_: Request, __: photo_routes.StorageUnavailable) -> JSONResponse:
        return _error(503, "storage_unavailable", "Photos can't be reached right now. Try again.")

    @app.exception_handler(catalog_routes.FamilyNotFound)
    async def no_family(_: Request, __: catalog_routes.FamilyNotFound) -> JSONResponse:
        return _error(404, "family_not_found", "The catalog has no such furniture.")

    @app.exception_handler(share_links.ShareNotFound)
    async def no_share(_: Request, __: share_links.ShareNotFound) -> JSONResponse:
        return _error(
            404,
            "share_not_found",
            "This link doesn't work. It may have expired or been turned off.",
        )

    @app.exception_handler(share_links.ShareLinkNotFound)
    async def no_share_link(_: Request, __: share_links.ShareLinkNotFound) -> JSONResponse:
        return _error(404, "share_link_not_found", "That link does not exist.")

    @app.exception_handler(share_links.TooManyShareLinks)
    async def too_many_links(_: Request, __: share_links.TooManyShareLinks) -> JSONResponse:
        return _error(
            409,
            "too_many_share_links",
            f"A room can have {share_links.MAX_ACTIVE_LINKS} working links. Turn one off first.",
        )

    @app.exception_handler(members.InviteNotFound)
    async def no_invite(_: Request, __: members.InviteNotFound) -> JSONResponse:
        return _error(
            404, "invite_not_found", "This invitation has been used, has expired or was withdrawn."
        )

    @app.exception_handler(members.TooManyInvites)
    async def too_many_invites(_: Request, __: members.TooManyInvites) -> JSONResponse:
        return _error(409, "too_many_invites", "This room has as many open invitations as it can.")

    @app.exception_handler(members.TooManyMembers)
    async def too_many_members(_: Request, __: members.TooManyMembers) -> JSONResponse:
        return _error(409, "too_many_members", "This room has as many people as it can.")

    @app.exception_handler(members.TooManyComments)
    async def too_many_comments(_: Request, __: members.TooManyComments) -> JSONResponse:
        return _error(409, "too_many_comments", "This room has as many comments as it can hold.")

    @app.exception_handler(members.OwnRoom)
    async def own_room(_: Request, __: members.OwnRoom) -> JSONResponse:
        return _error(409, "own_room", "This is your own room already.")

    @app.exception_handler(members.MemberNotFound)
    async def no_member(_: Request, __: members.MemberNotFound) -> JSONResponse:
        return _error(404, "member_not_found", "That person isn't in this room.")

    @app.exception_handler(members.CommentNotFound)
    async def no_comment(_: Request, __: members.CommentNotFound) -> JSONResponse:
        return _error(404, "comment_not_found", "That comment does not exist.")

    @app.exception_handler(admin_routes.NotAdmin)
    async def not_admin(_: Request, __: admin_routes.NotAdmin) -> JSONResponse:
        # The same answer as a route that doesn't exist.
        return _error(404, "not_found", "Not found.")

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception) -> JSONResponse:
        route = request.scope.get("route")
        error_events.record(
            request.app.state.session_factory,
            request.method,
            getattr(route, "path", "(no route)"),
            exc,
        )
        logger.exception("unexpected error", exc_info=exc)
        return _error(500, "server_error", "The server had a problem. Try again.")

    @app.exception_handler(OperationalError)
    async def database_down(_: Request, exc: OperationalError) -> JSONResponse:
        logger.error("database unavailable: %s", type(exc.orig).__name__)
        return _error(503, "database_unavailable", "The database is not reachable.")
