"""Per-client request limits, so one address cannot flood sign-in, shared links or the API.

Token buckets kept in this process's memory: each client gets a burst allowance
that refills at a steady rate. Several API processes each keep their own
buckets, so the real limit is this one times the number of processes; limits at
the hosting edge are still needed in front of a public deployment.

The client is the visitor's address as the web server reports it in
`x-roomfit-client-ip`, believed only alongside the shared secret
(`ROOMFIT_PROXY_SECRET`), since on some hosts the API can be reached directly.
Without it, the connection's own address is used.
"""

import hmac
import ipaddress
import math
import time
from collections.abc import Callable
from dataclasses import dataclass

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send


@dataclass(frozen=True)
class Policy:
    name: str
    burst: int
    per_second: float


# Starting a sign-in sends someone to the provider; a person needs a handful.
SIGN_IN = Policy("sign_in", burst=20, per_second=1 / 15)
# Public, unauthenticated, and each request is a database lookup by token hash.
SHARED = Policy("shared", burst=60, per_second=1.0)
# Everything else. Dragging furniture asks for a fit check up to ~8 times a second.
API = Policy("api", burst=600, per_second=10.0)

# Kept small and cheap: monitoring checks it often.
UNLIMITED = {"/api/health"}
# Above this many tracked clients, buckets that have refilled are forgotten.
MAX_TRACKED = 50_000


def policy_for(path: str) -> Policy | None:
    if not path.startswith("/api/") or path in UNLIMITED:
        return None
    if path in ("/api/auth/login", "/api/auth/callback"):
        return SIGN_IN
    if path.startswith("/api/v1/shared/"):
        return SHARED
    return API


class RateLimiter:
    """Token buckets keyed by policy and client."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._buckets: dict[tuple[str, str], tuple[float, float]] = {}
        self._policies: dict[str, Policy] = {}

    def take(self, policy: Policy, client: str) -> float:
        """Use one request. Returns 0 if allowed, else seconds until one is."""
        now = self._clock()
        key = (policy.name, client)
        tokens, seen = self._buckets.get(key, (float(policy.burst), now))
        tokens = min(float(policy.burst), tokens + (now - seen) * policy.per_second)
        if tokens < 1:
            self._buckets[key] = (tokens, now)
            return (1 - tokens) / policy.per_second
        if key not in self._buckets and len(self._buckets) >= MAX_TRACKED:
            self._forget_full(now)
        self._policies[policy.name] = policy
        self._buckets[key] = (tokens - 1, now)
        return 0.0

    def _forget_full(self, now: float) -> None:
        # A bucket that would be full again carries no information.
        for key, (tokens, seen) in list(self._buckets.items()):
            policy = self._policies[key[0]]
            if tokens + (now - seen) * policy.per_second >= policy.burst:
                del self._buckets[key]

    def __len__(self) -> int:
        return len(self._buckets)


CLIENT_HEADER = "x-roomfit-client-ip"
SECRET_HEADER = "x-roomfit-proxy-secret"


def client_of(scope: Scope, proxy_secret: str) -> str:
    if proxy_secret:
        headers = Headers(scope=scope)
        sent = headers.get(SECRET_HEADER, "")
        if sent and hmac.compare_digest(sent.encode(), proxy_secret.encode()):
            try:
                return str(ipaddress.ip_address(headers.get(CLIENT_HEADER, "")))
            except ValueError:
                pass
    client = scope.get("client")
    return str(client[0]) if client else "unknown"


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp, limiter: RateLimiter, proxy_secret: str = "") -> None:
        self.app = app
        self.limiter = limiter
        self.proxy_secret = proxy_secret

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        policy = policy_for(scope["path"]) if scope["type"] == "http" else None
        if policy is None:
            await self.app(scope, receive, send)
            return
        wait = self.limiter.take(policy, client_of(scope, self.proxy_secret))
        if wait:
            response = JSONResponse(
                {
                    "error": {
                        "code": "rate_limited",
                        "message": "Too many requests. Wait a moment and try again.",
                    }
                },
                status_code=429,
                headers={"Retry-After": str(max(1, math.ceil(wait))), "Cache-Control": "no-store"},
            )
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)
