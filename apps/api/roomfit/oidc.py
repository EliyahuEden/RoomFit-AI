"""A small OpenID Connect client: authorization code flow with PKCE.

Only standard endpoints are used, so any compliant provider works. Signature and
claim checks are done by PyJWT with a fixed algorithm allowlist; the token's own
header never chooses how it is verified.
"""

import base64
import hashlib
import logging
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote_plus, urlencode

import httpx2
import jwt

logger = logging.getLogger("roomfit.oidc")

ALLOWED_ALGORITHMS = ["RS256", "ES256"]
CLOCK_SKEW_SECONDS = 60
# An unknown key id triggers a refetch, but no more often than this.
KEY_REFRESH_SECONDS = 60


class OIDCError(Exception):
    """Sign-in failed. The message is for logs and never contains a token or code."""


class ProviderUnavailable(OIDCError):
    pass


@dataclass(frozen=True)
class Claims:
    subject: str
    email: str | None


def new_secret() -> str:
    return secrets.token_urlsafe(32)


def pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


class OIDCClient:
    def __init__(
        self, issuer: str, client_id: str, client_secret: str, http: httpx2.Client
    ) -> None:
        self.issuer = issuer
        self.client_id = client_id
        self._client_secret = client_secret
        self.http = http
        self._lock = threading.Lock()
        self._metadata: dict[str, Any] | None = None
        self._keys: list[dict[str, Any]] = []
        self._keys_fetched_at = float("-inf")

    # ------------------------------------------------------------ provider data

    def _get_json(self, url: str) -> dict[str, Any]:
        try:
            response = self.http.get(url)
            response.raise_for_status()
            body = response.json()
        except (httpx2.HTTPError, ValueError) as error:
            raise ProviderUnavailable(f"could not read {url}: {type(error).__name__}") from error
        if not isinstance(body, dict):
            raise ProviderUnavailable(f"unexpected response from {url}")
        return body

    def metadata(self) -> dict[str, Any]:
        with self._lock:
            if self._metadata is None:
                url = self.issuer.rstrip("/") + "/.well-known/openid-configuration"
                found = self._get_json(url)
                if found.get("issuer") != self.issuer:
                    raise OIDCError("the provider reports a different issuer than configured")
                for key in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
                    endpoint = found.get(key)
                    if not isinstance(endpoint, str):
                        raise OIDCError(f"the provider does not publish {key}")
                    if self.issuer.startswith("https://") and not endpoint.startswith("https://"):
                        raise OIDCError(f"{key} must use https")
                self._metadata = found
            return self._metadata

    def _signing_key(self, key_id: str | None) -> dict[str, Any]:
        jwks_uri = self.metadata()["jwks_uri"]
        with self._lock:
            match = self._match(key_id)
            if match is None and time.monotonic() - self._keys_fetched_at >= KEY_REFRESH_SECONDS:
                keys = self._get_json(jwks_uri).get("keys", [])
                self._keys = [k for k in keys if isinstance(k, dict) and k.get("use") != "enc"]
                self._keys_fetched_at = time.monotonic()
                match = self._match(key_id)
        if match is None:
            raise OIDCError("the token is signed with an unknown key")
        return match

    def _match(self, key_id: str | None) -> dict[str, Any] | None:
        if key_id is None:
            return self._keys[0] if len(self._keys) == 1 else None
        return next((k for k in self._keys if k.get("kid") == key_id), None)

    # ------------------------------------------------------------ the flow

    def authorization_url(self, redirect_uri: str, state: str, nonce: str, verifier: str) -> str:
        query = urlencode(
            {
                "response_type": "code",
                "client_id": self.client_id,
                "redirect_uri": redirect_uri,
                "scope": "openid email",
                "state": state,
                "nonce": nonce,
                "code_challenge": pkce_challenge(verifier),
                "code_challenge_method": "S256",
            }
        )
        endpoint = self.metadata()["authorization_endpoint"]
        return f"{endpoint}{'&' if '?' in endpoint else '?'}{query}"

    def exchange_code(self, code: str, redirect_uri: str, verifier: str) -> str:
        endpoint = self.metadata()["token_endpoint"]
        try:
            response = self.http.post(
                endpoint,
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "code_verifier": verifier,
                },
                # RFC 6749 section 2.3.1: form-encode both before Basic encoding.
                auth=(quote_plus(self.client_id), quote_plus(self._client_secret)),
            )
        except httpx2.HTTPError as error:
            raise ProviderUnavailable(f"token request failed: {type(error).__name__}") from error
        if response.status_code != 200:
            raise OIDCError(f"the provider refused the code (HTTP {response.status_code})")
        try:
            token = response.json()["id_token"]
        except (ValueError, KeyError, TypeError) as error:
            raise OIDCError("the provider returned no ID token") from error
        if not isinstance(token, str):
            raise OIDCError("the provider returned no ID token")
        return token

    def verify_id_token(self, token: str, nonce: str) -> Claims:
        try:
            header = jwt.get_unverified_header(token)
            if header.get("alg") not in ALLOWED_ALGORITHMS:
                raise OIDCError("the token uses a signing algorithm that is not allowed")
            key = jwt.PyJWK(self._signing_key(header.get("kid")), algorithm=header["alg"])
            claims = jwt.decode(
                token,
                key=key,
                algorithms=ALLOWED_ALGORITHMS,
                audience=self.client_id,
                issuer=self.issuer,
                leeway=CLOCK_SKEW_SECONDS,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
            )
        except jwt.PyJWTError as error:
            raise OIDCError(f"the ID token is not valid: {type(error).__name__}") from error

        audience = claims["aud"]
        if isinstance(audience, list) and len(audience) > 1 and claims.get("azp") != self.client_id:
            raise OIDCError("the token was issued for another application")
        received = claims.get("nonce")
        if not isinstance(received, str) or not secrets.compare_digest(
            received.encode(), nonce.encode()
        ):
            raise OIDCError("the token does not belong to this sign-in attempt")
        subject = claims["sub"]
        if not isinstance(subject, str) or not 0 < len(subject) <= 255:
            raise OIDCError("the token has no usable subject")
        email = claims.get("email")
        return Claims(subject=subject, email=email[:320] if isinstance(email, str) else None)

    def end_session_url(self, post_logout_redirect_uri: str) -> str | None:
        """Where to sign out at the provider too, if it supports that."""
        try:
            endpoint = self.metadata().get("end_session_endpoint")
        except OIDCError:
            return None
        if not isinstance(endpoint, str):
            return None
        # The browser navigates here, so only a web address of the expected kind.
        wanted = ("https://",) if self.issuer.startswith("https://") else ("https://", "http://")
        if not endpoint.startswith(wanted):
            return None
        query = urlencode(
            {"client_id": self.client_id, "post_logout_redirect_uri": post_logout_redirect_uri}
        )
        return f"{endpoint}{'&' if '?' in endpoint else '?'}{query}"
