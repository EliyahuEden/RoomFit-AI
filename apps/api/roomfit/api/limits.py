"""Reject oversized request bodies, including chunked ones with no Content-Length."""

import re

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class _TooLarge(Exception):
    pass


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes: int, larger: dict[str, int] | None = None) -> None:
        self.app = app
        self.max_bytes = max_bytes
        # POST paths (regular expressions) allowed a bigger body, such as photo uploads.
        self.larger = [(re.compile(path), size) for path, size in (larger or {}).items()]

    def limit_for(self, scope: Scope) -> int:
        if scope["method"] == "POST":
            for pattern, size in self.larger:
                if pattern.match(scope["path"]):
                    return size
        return self.max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Read the whole body up front: raising from inside the framework's own
        # body parsing would be reported as a generic parse error instead.
        chunks: list[Message] = []
        size = 0
        limit = self.limit_for(scope)
        while True:
            message = await receive()
            chunks.append(message)
            size += len(message.get("body", b""))
            if size > limit:
                response = JSONResponse(
                    {"error": {"code": "body_too_large", "message": "The request is too large."}},
                    status_code=413,
                )
                await response(scope, receive, send)
                return
            if message["type"] != "http.request" or not message.get("more_body", False):
                break

        async def replay() -> Message:
            return chunks.pop(0) if chunks else await receive()

        await self.app(scope, replay, send)
