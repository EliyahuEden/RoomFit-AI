"""Cross-site request protection, response caching rules and log redaction."""

import logging

from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class SameOriginMiddleware:
    """Refuse state-changing requests that do not come from our own pages.

    Sign-in uses a cookie, which a browser attaches no matter who asked. SameSite
    helps, but sibling subdomains count as the same site. Browsers always send
    Origin on these methods and pages cannot forge it. A missing Origin is refused.

    Also marks API responses as not cacheable, since they hold private data.
    """

    def __init__(self, app: ASGIApp, origin: str) -> None:
        self.app = app
        self.origin = origin

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        if (
            scope["method"] not in SAFE_METHODS
            and Headers(scope=scope).get("origin") != self.origin
        ):
            response = JSONResponse(
                {
                    "error": {
                        "code": "cross_origin",
                        "message": "This request did not come from the RoomFit site.",
                    }
                },
                status_code=403,
            )
            await response(scope, receive, send)
            return

        async def no_store(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, no_store)


SHARED_PREFIX = "/api/v1/shared/"
INVITE_PREFIX = "/api/v1/invites/"


class RedactAuthQuery(logging.Filter):
    """Keep one-time sign-in codes and share-link tokens out of the access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) >= 3 and isinstance(args[2], str):
            path, _, query = args[2].partition("?")
            if query and path.startswith("/api/auth/"):
                record.args = (*args[:2], f"{path}?[redacted]", *args[3:])
            elif path.startswith(SHARED_PREFIX):
                record.args = (*args[:2], f"{SHARED_PREFIX}[redacted]", *args[3:])
            elif path.startswith(INVITE_PREFIX):
                record.args = (*args[:2], f"{INVITE_PREFIX}[redacted]", *args[3:])
        return True


HEALTH_PATH = "/api/health"


class TrustedHostExceptHealth(TrustedHostMiddleware):
    """Refuse unknown Host headers (DNS rebinding), except on the health check.

    Hosting platforms probe health from inside their network with a Host header
    of their choosing. The health check returns no user data.
    """

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"] == HEALTH_PATH:
            await self.app(scope, receive, send)
            return
        await super().__call__(scope, receive, send)
