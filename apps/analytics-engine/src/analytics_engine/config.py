from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../../.env", ".env"), extra="ignore")

    analytics_host: str = "0.0.0.0"
    analytics_port: int = 8000
    database_url: str | None = None
    # Shared secret the API sends so only the platform can call the engine.
    analytics_internal_token: str | None = None


@lru_cache
def get_settings() -> Settings:
    return Settings()
