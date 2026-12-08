from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Storage: local SQLite by default; Turso in production, e.g.
    # sqlite+libsql://<db>-<org>.turso.io?secure=true  (+ TURSO_AUTH_TOKEN)
    database_url: str = "sqlite:///./flight_agent.db"
    turso_auth_token: str | None = None

    # LLM routing (LiteLLM). Primary is Gemini; fallbacks are tried in order.
    gemini_api_key: str | None = None
    llm_primary_model: str = "gemini/gemini-2.5-flash"
    llm_fallback_models: str = "gemini/gemini-2.5-flash-lite"  # comma-separated LiteLLM ids
    llm_timeout_s: float = 20.0

    # Flight data: Duffel when a token is set, otherwise the mock provider.
    duffel_access_token: str | None = None
    duffel_base_url: str = "https://api.duffel.com"
    flight_provider: str = "auto"  # auto | duffel | mock

    # Workers
    celery_broker_url: str = "amqp://guest:guest@localhost:5672//"
    redis_url: str = "redis://localhost:6379/0"
    tracker_scan_interval_s: int = 300
    celery_eager: bool = False  # run tasks inline (tests / no broker)

    cors_origins: str = "http://localhost:3000"

    # Accounts. SECRET_KEY signs login tokens; without one, a random key is made per process,
    # so everyone is signed out on restart. ADMIN_EMAILS (comma-separated) become admins when they register.
    secret_key: str | None = None
    token_ttl_hours: int = 168
    admin_emails: str = ""

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.admin_emails.split(",") if e.strip()}

    @property
    def fallback_models(self) -> list[str]:
        return [m.strip() for m in self.llm_fallback_models.split(",") if m.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
