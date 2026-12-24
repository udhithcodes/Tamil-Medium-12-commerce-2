from __future__ import annotations

import logging
from typing import Any

import httpx
import jwt
from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.session import get_db
from app.models.entities import Profile

logger = logging.getLogger(__name__)


def _verify_supabase_token(token: str) -> dict[str, Any]:
    """
    Verifies a Supabase Auth JWT.
    1. If SUPABASE_JWT_SECRET is configured, validates HS256 locally first.
    2. Otherwise (or for RS256/ES256 tokens), calls Supabase /auth/v1/user endpoint.
    """
    settings = get_settings()

    if settings.supabase_jwt_secret:
        try:
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                options={"verify_aud": True},
            )
            return {
                "id": payload["sub"],
                "email": payload.get("email", ""),
                "user_metadata": payload.get("user_metadata") or {},
            }
        except jwt.ExpiredSignatureError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired. Please sign in again.",
            ) from exc
        except jwt.InvalidTokenError:
            # Fall through to Supabase Auth API verification if token uses asymmetric signing (ES256/RS256)
            pass

    if settings.supabase_url and settings.supabase_anon_key:
        try:
            with httpx.Client(timeout=8.0) as client:
                resp = client.get(
                    f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
                    headers={
                        "Authorization": f"Bearer {token}",
                        "apikey": settings.supabase_anon_key,
                    },
                )
            if resp.status_code == 200:
                data = resp.json()
                return {
                    "id": data["id"],
                    "email": data.get("email", ""),
                    "user_metadata": data.get("user_metadata") or {},
                }
        except httpx.HTTPError as exc:
            logger.warning("Supabase auth API check failed: %s", exc)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token.",
    )


def _upsert_profile(db: Session, auth_info: dict[str, Any]) -> Profile:
    settings = get_settings()
    user_id = str(auth_info["id"])
    email = (auth_info.get("email") or "").strip().lower()
    meta = auth_info.get("user_metadata") or {}
    full_name = meta.get("full_name") or meta.get("name") or (email.split("@")[0] if email else "Student")
    avatar_url = meta.get("avatar_url") or meta.get("picture")

    profile = db.get(Profile, user_id)
    should_be_admin = bool(email and email in settings.admin_email_set)

    if profile is None:
        profile = Profile(
            id=user_id,
            email=email or f"{user_id}@placeholder.local",
            full_name=full_name,
            avatar_url=avatar_url,
            role="admin" if should_be_admin else "student",
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    else:
        changed = False
        if full_name and not profile.full_name:
            profile.full_name = full_name
            changed = True
        if avatar_url and profile.avatar_url != avatar_url:
            profile.avatar_url = avatar_url
            changed = True
        if email and profile.email != email:
            profile.email = email
            changed = True
        if should_be_admin and profile.role != "admin":
            profile.role = "admin"
            changed = True
        if changed:
            db.commit()
            db.refresh(profile)

    return profile


def get_current_user(
    authorization: str | None = Header(default=None),
    x_dev_user_id: str | None = Header(default=None),
    x_dev_user_email: str | None = Header(default=None),
    x_dev_user_role: str | None = Header(default=None),
    x_dev_user_name: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Profile:
    settings = get_settings()

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        auth_info = _verify_supabase_token(token)
        return _upsert_profile(db, auth_info)

    # Strictly gated dev/test auth headers (OFF by default in production)
    if settings.allow_dev_auth and x_dev_user_id:
        email = (x_dev_user_email or f"{x_dev_user_id}@local.test").lower()
        role = "admin" if (x_dev_user_role == "admin" or email in settings.admin_email_set) else "student"
        profile = db.get(Profile, x_dev_user_id)
        if profile is None:
            profile = Profile(
                id=x_dev_user_id,
                email=email,
                full_name=x_dev_user_name or "Test Student",
                role=role,
            )
            db.add(profile)
            db.commit()
            db.refresh(profile)
        return profile

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required. Please continue with Google.",
    )


def require_admin(user: Profile = Depends(get_current_user)) -> Profile:
    if user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access required.",
        )
    return user
