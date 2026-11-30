from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

LOCAL_DATABASE_URL = "postgresql+psycopg://roomfit:roomfit_local_only@127.0.0.1:5433/roomfit"
# The local test provider in compose.yaml. These values are public on purpose.
LOCAL_OIDC_ISSUER = "http://127.0.0.1:5556/dex"
LOCAL_OIDC_CLIENT_ID = "roomfit-local"
LOCAL_OIDC_CLIENT_SECRET = "roomfit-local-only-secret"

_LOOPBACK = {"localhost", "127.0.0.1", "::1"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ROOMFIT_")

    env: Literal["development", "test", "production"] = "development"
    database_url: str = LOCAL_DATABASE_URL
    # Rejects other Host headers, which blocks DNS-rebinding against the local API.
    allowed_hosts: list[str] = ["localhost", "127.0.0.1"]
    max_request_bytes: int = 512 * 1024
    max_projects_per_user: int = 100

    # The web origin people use. Redirects, cookies and the cross-site request
    # check are all based on it.
    public_url: str = "http://localhost:3100"
    oidc_issuer: str = LOCAL_OIDC_ISSUER
    oidc_client_id: str = LOCAL_OIDC_CLIENT_ID
    oidc_client_secret: SecretStr = SecretStr(LOCAL_OIDC_CLIENT_SECRET)
    session_lifetime_hours: int = 168
    session_idle_hours: int = 24

    @property
    def public_origin(self) -> str:
        parts = urlsplit(self.public_url)
        return f"{parts.scheme}://{parts.netloc}"

    @property
    def secure_cookies(self) -> bool:
        return self.public_url.startswith("https://")


def serves_the_public(settings: Settings) -> bool:
    """True when the strict checks apply. Declaring production is not required:
    any real web address triggers them, so a forgotten ROOMFIT_ENV cannot skip them."""
    if settings.env == "production":
        return True
    return (
        settings.env != "test" and (urlsplit(settings.public_url).hostname or "") not in _LOOPBACK
    )


def production_problems(settings: Settings) -> list[str]:
    """Why these settings must not serve the public. Empty means no known problem."""
    problems = []
    for name, url in (("public_url", settings.public_url), ("oidc_issuer", settings.oidc_issuer)):
        parts = urlsplit(url)
        if parts.scheme != "https":
            problems.append(f"ROOMFIT_{name.upper()} must use https.")
        if (parts.hostname or "") in _LOOPBACK:
            problems.append(f"ROOMFIT_{name.upper()} points at this machine.")
    secret = settings.oidc_client_secret.get_secret_value()
    if secret == LOCAL_OIDC_CLIENT_SECRET or len(secret) < 16:
        problems.append("ROOMFIT_OIDC_CLIENT_SECRET is missing, short, or the public test value.")
    if settings.oidc_client_id == LOCAL_OIDC_CLIENT_ID:
        problems.append("ROOMFIT_OIDC_CLIENT_ID is the local test client.")
    if settings.database_url == LOCAL_DATABASE_URL or "local_only" in settings.database_url:
        problems.append("ROOMFIT_DATABASE_URL uses the local development credentials.")
    if set(settings.allowed_hosts) <= _LOOPBACK or "*" in settings.allowed_hosts:
        problems.append("ROOMFIT_ALLOWED_HOSTS must name the real hosts, without wildcards.")
    return problems


@lru_cache
def get_settings() -> Settings:
    return Settings()
