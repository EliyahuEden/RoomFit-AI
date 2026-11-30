"""An in-process OpenID Connect provider that can also misbehave on request.

It enforces what a real provider enforces (client secret, one-time codes, PKCE,
exact redirect URI), and lets a test tamper with the token it issues.
"""

import base64
import hashlib
import json
import secrets
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs

import httpx2
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

ISSUER = "https://idp.test"
CLIENT_ID = "roomfit-test-client"
CLIENT_SECRET = "test-client-secret-value"


def new_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def public_jwk(key: rsa.RSAPrivateKey, key_id: str) -> dict[str, Any]:
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    return {**jwk, "kid": key_id, "use": "sig", "alg": "RS256"}


_SIGNING_KEY = new_key()


@dataclass
class FakeProvider:
    key: rsa.RSAPrivateKey = field(default_factory=lambda: _SIGNING_KEY)
    key_id: str = "key-1"
    codes: dict[str, dict[str, Any]] = field(default_factory=dict)
    token_requests: int = 0
    end_session_endpoint: str | None = None
    down: bool = False
    discovery_issuer: str = ISSUER
    # Tampering
    claim_overrides: dict[str, Any] = field(default_factory=dict)
    drop_claims: tuple[str, ...] = ()
    forge: Any = None  # callable(claims) -> token string

    def issue_code(
        self, subject: str, email: str | None, nonce: str, challenge: str, redirect_uri: str
    ) -> str:
        code = secrets.token_urlsafe(16)
        self.codes[code] = {
            "sub": subject,
            "email": email,
            "nonce": nonce,
            "challenge": challenge,
            "redirect_uri": redirect_uri,
        }
        return code

    def id_token(self, grant: dict[str, Any]) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {
            "iss": ISSUER,
            "aud": CLIENT_ID,
            "sub": grant["sub"],
            "email": grant["email"],
            "nonce": grant["nonce"],
            "iat": now,
            "exp": now + 300,
        }
        claims.update(self.claim_overrides)
        for name in self.drop_claims:
            claims.pop(name, None)
        if self.forge:
            return self.forge(claims)
        return jwt.encode(claims, self.key, algorithm="RS256", headers={"kid": self.key_id})

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        if self.down:
            raise httpx2.ConnectError("provider is down", request=request)
        path = request.url.path
        if path == "/.well-known/openid-configuration":
            document = {
                "issuer": self.discovery_issuer,
                "authorization_endpoint": f"{ISSUER}/authorize",
                "token_endpoint": f"{ISSUER}/token",
                "jwks_uri": f"{ISSUER}/keys",
            }
            if self.end_session_endpoint:
                document["end_session_endpoint"] = self.end_session_endpoint
            return httpx2.Response(200, json=document)
        if path == "/keys":
            return httpx2.Response(200, json={"keys": [public_jwk(self.key, self.key_id)]})
        if path == "/token":
            return self._token(request)
        return httpx2.Response(404)

    def _token(self, request: httpx2.Request) -> httpx2.Response:
        self.token_requests += 1
        expected = base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
        if request.headers.get("authorization") != f"Basic {expected}":
            return httpx2.Response(401, json={"error": "invalid_client"})
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        grant = self.codes.pop(form.get("code", ""), None)  # codes work once
        if grant is None or form.get("redirect_uri") != grant["redirect_uri"]:
            return httpx2.Response(400, json={"error": "invalid_grant"})
        digest = hashlib.sha256(form.get("code_verifier", "").encode()).digest()
        if base64.urlsafe_b64encode(digest).rstrip(b"=").decode() != grant["challenge"]:
            return httpx2.Response(400, json={"error": "invalid_grant"})
        return httpx2.Response(
            200, json={"access_token": "unused", "id_token": self.id_token(grant)}
        )
