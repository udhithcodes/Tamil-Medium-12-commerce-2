from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import admin, chapters, exams, learning, profile
from app.core.config import get_settings
from app.core.rate_limit import SimpleRateLimitMiddleware
from app.database.schema_sync import ensure_postgres_mode_constraints
from app.database.seed import seed_database_if_empty
from app.database.session import Base, SessionLocal, engine
from app.models import entities  # noqa: F401  (register metadata)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    is_vercel = os.environ.get("VERCEL") == "1"
    # Create tables automatically for local SQLite dev/testing.
    # On Vercel/production, run supabase/migrations/001_initial_schema.sql in Supabase first.
    if not settings.is_postgres and not is_vercel:
        Base.metadata.create_all(bind=engine)
        with SessionLocal() as db:
            seed_database_if_empty(db)
    elif settings.is_postgres:
        ensure_postgres_mode_constraints(engine)
    elif is_vercel and not settings.is_postgres:
        logger.error("DATABASE_URL is not configured on Vercel; PostgreSQL connection required.")
    logger.info("Started %s (env=%s)", settings.app_name, settings.environment)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(SimpleRateLimitMiddleware, max_requests_per_minute=settings.rate_limit_per_minute)

    app.include_router(profile.router)
    app.include_router(chapters.router)
    app.include_router(learning.router)
    app.include_router(exams.router)
    app.include_router(admin.router)

    @app.get("/")
    def root():
        return {"service": settings.app_name, "status": "ok", "docs": "/docs"}

    @app.get("/api/health")
    def health():
        return {"status": "healthy", "environment": settings.environment}

    return app


app = create_app()
