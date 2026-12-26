from __future__ import annotations

import logging
import threading
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

logger = logging.getLogger(__name__)

_SYNC_LOCK = threading.Lock()
_SYNCED_BINDS: set[str] = set()

_INSPECT_CONSTRAINTS_SQL = text(
    """
    SELECT tbl.relname AS table_name, c.conname AS constraint_name, pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint c
    JOIN pg_class tbl ON tbl.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = 'public'
      AND tbl.relname IN ('learning_sessions', 'exams')
      AND c.contype = 'c'
    """
)

_UPGRADE_LEARNING_MODE_SQL = text(
    """
    DO $$
    DECLARE
        r RECORD;
    BEGIN
        FOR r IN (
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class tbl ON tbl.oid = c.conrelid
            JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
            JOIN pg_attribute col ON col.attrelid = tbl.oid AND col.attnum = ANY(c.conkey)
            WHERE ns.nspname = 'public'
              AND tbl.relname = 'learning_sessions'
              AND col.attname = 'mode'
              AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) NOT LIKE '%match_following%'
        ) LOOP
            EXECUTE format('ALTER TABLE public.learning_sessions DROP CONSTRAINT IF EXISTS %I', r.conname);
        END LOOP;

        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint c
            JOIN pg_class tbl ON tbl.oid = c.conrelid
            JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
            JOIN pg_attribute col ON col.attrelid = tbl.oid AND col.attnum = ANY(c.conkey)
            WHERE ns.nspname = 'public'
              AND tbl.relname = 'learning_sessions'
              AND col.attname = 'mode'
              AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) LIKE '%match_following%'
        ) THEN
            ALTER TABLE public.learning_sessions
                ADD CONSTRAINT learning_sessions_mode_check
                CHECK (mode IN ('standard', 'incorrect_only', 'interactive_2m', 'interactive', 'match_following'));
        END IF;
    EXCEPTION
        WHEN duplicate_object THEN NULL;
    END $$;
    """
)

_UPGRADE_EXAM_MODE_SQL = text(
    """
    DO $$
    DECLARE
        r RECORD;
    BEGIN
        FOR r IN (
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class tbl ON tbl.oid = c.conrelid
            JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
            JOIN pg_attribute col ON col.attrelid = tbl.oid AND col.attnum = ANY(c.conkey)
            WHERE ns.nspname = 'public'
              AND tbl.relname = 'exams'
              AND col.attname = 'exam_mode'
              AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) NOT LIKE '%all_mcq%'
        ) LOOP
            EXECUTE format('ALTER TABLE public.exams DROP CONSTRAINT IF EXISTS %I', r.conname);
        END LOOP;

        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint c
            JOIN pg_class tbl ON tbl.oid = c.conrelid
            JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
            JOIN pg_attribute col ON col.attrelid = tbl.oid AND col.attnum = ANY(c.conkey)
            WHERE ns.nspname = 'public'
              AND tbl.relname = 'exams'
              AND col.attname = 'exam_mode'
              AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) LIKE '%all_mcq%'
        ) THEN
            ALTER TABLE public.exams
                ADD CONSTRAINT exams_exam_mode_check
                CHECK (exam_mode IN ('100_q', 'all_mcq', '150_q', 'full_syllabus', 'chapter_wise', 'custom'));
        END IF;
    EXCEPTION
        WHEN duplicate_object THEN NULL;
    END $$;
    """
)


def _resolve_engine(bind: Engine | Connection | Any) -> Engine | None:
    if isinstance(bind, Engine):
        return bind
    return getattr(bind, "engine", None)


def ensure_postgres_mode_constraints(bind: Engine | Connection | Any, *, force: bool = False) -> bool:
    """
    Idempotently upgrades stale Supabase/PostgreSQL CHECK constraints on
    `learning_sessions.mode` and `exams.exam_mode` so interactive learning and
    all-MCQ exam modes work without manual SQL intervention after deployment.
    Returns True if up-to-date (or non-PostgreSQL), False if DDL failed.
    """
    engine = _resolve_engine(bind)
    if engine is None or engine.dialect.name != "postgresql":
        return True

    bind_key = f"{engine.url.render_as_string(hide_password=True)}#{id(engine)}"
    if not force and bind_key in _SYNCED_BINDS:
        return True

    with _SYNC_LOCK:
        if not force and bind_key in _SYNCED_BINDS:
            return True
        try:
            with engine.connect() as conn:
                rows = conn.execute(_INSPECT_CONSTRAINTS_SQL).all()

            needs_learning_fix = False
            needs_exam_fix = False
            for row in rows:
                table_name = row[0]
                cname = (row[1] or "").lower()
                cdef = row[2] or ""
                if table_name == "learning_sessions" and (
                    cname == "learning_sessions_mode_check"
                    or ("incorrect_only" in cdef and "mode" in cdef)
                ):
                    if "match_following" not in cdef:
                        needs_learning_fix = True
                elif table_name == "exams" and (
                    cname == "exams_exam_mode_check"
                    or ("full_syllabus" in cdef and "exam_mode" in cdef)
                ):
                    if "all_mcq" not in cdef:
                        needs_exam_fix = True

            if needs_learning_fix or needs_exam_fix:
                with engine.begin() as tx:
                    tx.execute(text("SET LOCAL lock_timeout = '2000ms'"))
                    if needs_learning_fix:
                        logger.info("Upgrading PostgreSQL CHECK constraint on learning_sessions.mode")
                        tx.execute(_UPGRADE_LEARNING_MODE_SQL)
                    if needs_exam_fix:
                        logger.info("Upgrading PostgreSQL CHECK constraint on exams.exam_mode")
                        tx.execute(_UPGRADE_EXAM_MODE_SQL)

            _SYNCED_BINDS.add(bind_key)
            return True
        except Exception as exc:
            logger.warning("Could not verify/upgrade PostgreSQL mode CHECK constraints: %s", exc)
            return False
