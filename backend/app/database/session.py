from __future__ import annotations

import os
from fastapi import HTTPException, status
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def _normalize_db_url(url: str) -> str:
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    if url.startswith("postgresql://") and "+psycopg" not in url:
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


settings = get_settings()
db_url = _normalize_db_url(settings.database_url)
is_vercel = os.environ.get("VERCEL") == "1"

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
    engine_kwargs = {"connect_args": connect_args, "pool_pre_ping": True, "future": True}
else:
    # Disable server-side prepared statements so Supabase Poolers work cleanly.
    # Use a small connection pool (reused across warm Fluid Compute invocations)
    # instead of NullPool to avoid repeating TCP+SSL handshakes on every request.
    connect_args = {"prepare_threshold": None, "connect_timeout": 10}
    engine_kwargs = {
        "connect_args": connect_args,
        "pool_pre_ping": True,
        "pool_recycle": 240,
        "pool_size": 2 if is_vercel else 5,
        "max_overflow": 3 if is_vercel else 10,
        "future": True,
    }

engine = create_engine(db_url, **engine_kwargs)

if db_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _enable_sqlite_fk(dbapi_conn, _connection_record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db():
    if is_vercel and not settings.is_postgres:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="DATABASE_URL is not configured. Add your Supabase PostgreSQL URI to Vercel Environment Variables.",
        )
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
