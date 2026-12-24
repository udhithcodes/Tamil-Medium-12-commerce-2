"""Vercel FastAPI entrypoint exposing the ASGI `app` instance."""

from app.main import app

__all__ = ["app"]
