-- =============================================================================
-- Migration: 003_allow_interactive_and_all_mcq_modes.sql
-- Fixes PostgreSQL CHECK constraints so Learning Interactive 2M/3M sessions
-- ('interactive_2m', 'interactive') and Real Exam All 140 MCQs ('all_mcq')
-- can be stored without violating 001_initial_schema.sql constraints.
-- =============================================================================

DO $$
DECLARE
    r RECORD;
BEGIN
    -- 1. Upgrade public.learning_sessions mode CHECK constraint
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
          AND pg_get_constraintdef(c.oid) NOT LIKE '%interactive_2m%'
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
          AND pg_get_constraintdef(c.oid) LIKE '%interactive_2m%'
    ) THEN
        ALTER TABLE public.learning_sessions
            ADD CONSTRAINT learning_sessions_mode_check
            CHECK (mode IN ('standard', 'incorrect_only', 'interactive_2m', 'interactive'));
    END IF;

    -- 2. Upgrade public.exams exam_mode CHECK constraint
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
