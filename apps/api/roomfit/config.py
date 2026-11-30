from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

LOCAL_DATABASE_URL = "postgresql+psycopg://roomfit:roomfit_local_only@127.0.0.1:5433/roomfit"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ROOMFIT_")

    env: Literal["development", "test", "production"] = "development"
    database_url: str = LOCAL_DATABASE_URL
    # Rejects other Host headers, which blocks DNS-rebinding against the local API.
    allowed_hosts: list[str] = ["localhost", "127.0.0.1"]
    max_request_bytes: int = 512 * 1024
    max_projects_per_user: int = 100


@lru_cache
def get_settings() -> Settings:
    return Settings()
