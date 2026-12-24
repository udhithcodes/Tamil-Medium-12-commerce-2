from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(PROJECT_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Tamil Nadu 12th Commerce Exam & Learning Platform API"
    environment: str = "development"
    debug: bool = False

    # Database: Set to Supabase PostgreSQL connection string in production.
    # Leave default for local development/testing (SQLite auto-seeded from questions_master.json).
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'local_dev.db').as_posix()}"

    # Supabase Auth configuration (never expose service-role key to frontend!)
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_jwt_secret: str = ""
    supabase_service_role_key: str = ""

    # Comma-separated list of admin email addresses automatically promoted on profile sync
    admin_emails: str = ""

    # Development-only auth bypass for automated tests (NEVER enable in production!)
    allow_dev_auth: bool = False

    # CORS origins (comma-separated)
    allowed_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173,https://tamil-medium-12-commerce-2.vercel.app"
    )

    # Rate limit (requests per minute per IP)
    rate_limit_per_minute: int = 180

    # Seed file path
    seed_master_json: str = str(PROJECT_ROOT / "supabase" / "seed" / "questions_master.json")
    extraction_report_json: str = str(
        PROJECT_ROOT / "supabase" / "seed" / "extraction_completeness_report.json"
    )

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.admin_emails.split(",") if e.strip()}

    @property
    def is_postgres(self) -> bool:
        return self.database_url.startswith("postgresql") or self.database_url.startswith("postgres://")


@lru_cache
def get_settings() -> Settings:
    return Settings()
