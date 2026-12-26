-- =============================================================================
-- Migration: 004_allow_match_modes.sql
-- Upgrades public.learning_sessions mode CHECK constraint to also support
-- standalone Match the Following ('match_following').
-- =============================================================================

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

