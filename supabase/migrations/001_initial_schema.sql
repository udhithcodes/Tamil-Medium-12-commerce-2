-- =============================================================================
-- Tamil Nadu 12th Commerce Exam & Learning Platform (Tamil Medium 2026-2027)
-- Migration: 001_initial_schema.sql
-- Database: Supabase PostgreSQL
-- =============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. PROFILES (Linked to auth.users)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL DEFAULT '',
    email TEXT UNIQUE NOT NULL,
    avatar_url TEXT,
    role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- Helper function to check if current user is an admin (SECURITY DEFINER avoids RLS recursion)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND role = 'admin'
    );
$$;

-- Trigger to auto-create/update profile on Google OAuth sign-in
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, full_name, email, avatar_url)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture')
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
        updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Generic updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- =============================================================================
-- 2. CHAPTERS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.chapters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_number INTEGER NOT NULL UNIQUE CHECK (chapter_number > 0),
    tamil_title TEXT NOT NULL,
    source_pages TEXT,
    display_order INTEGER NOT NULL,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chapters_order ON public.chapters(display_order);

DROP TRIGGER IF EXISTS trg_chapters_updated_at ON public.chapters;
CREATE TRIGGER trg_chapters_updated_at
    BEFORE UPDATE ON public.chapters
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 3. QUESTIONS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_id UUID NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
    question_number TEXT NOT NULL,
    question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'very_short', 'short', 'long', 'other')),
    marks INTEGER NOT NULL CHECK (marks > 0),
    marks_basis TEXT NOT NULL DEFAULT 'TN_12TH_COMMERCE_STANDARD_PATTERN',
    question_text TEXT NOT NULL,
    options JSONB,
    correct_answer TEXT,
    answer_text TEXT,
    explanation TEXT,
    source_page INTEGER,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    needs_review BOOLEAN NOT NULL DEFAULT FALSE,
    review_note TEXT,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_chapter_type_qnum UNIQUE (chapter_id, question_type, question_number)
);

CREATE INDEX IF NOT EXISTS idx_questions_chapter_id ON public.questions(chapter_id);
CREATE INDEX IF NOT EXISTS idx_questions_type ON public.questions(question_type);
CREATE INDEX IF NOT EXISTS idx_questions_published_verified ON public.questions(is_published, is_verified);
CREATE INDEX IF NOT EXISTS idx_questions_needs_review ON public.questions(needs_review) WHERE needs_review = TRUE;

DROP TRIGGER IF EXISTS trg_questions_updated_at ON public.questions;
CREATE TRIGGER trg_questions_updated_at
    BEFORE UPDATE ON public.questions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 4. EXTRACTION REPORTS (PDF Completeness Audit)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.extraction_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_document TEXT NOT NULL,
    total_pages INTEGER NOT NULL,
    total_chapters INTEGER NOT NULL,
    total_questions INTEGER NOT NULL,
    verified_questions INTEGER NOT NULL,
    flagged_for_review INTEGER NOT NULL,
    breakdown_by_type JSONB NOT NULL,
    report_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 5. LEARNING SESSIONS (With 5-Question Batch & Retry Queue Persistence)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.learning_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    chapter_id UUID REFERENCES public.chapters(id) ON DELETE SET NULL,
    chapter_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    question_types JSONB NOT NULL DEFAULT '["mcq","very_short","short","long"]'::jsonb,
    mode TEXT NOT NULL DEFAULT 'standard' CHECK (mode IN ('standard', 'incorrect_only', 'interactive_2m', 'interactive')),
    question_order JSONB NOT NULL DEFAULT '[]'::jsonb,
    current_question_id UUID REFERENCES public.questions(id) ON DELETE SET NULL,
    current_batch INTEGER NOT NULL DEFAULT 1 CHECK (current_batch >= 1),
    retry_queue JSONB NOT NULL DEFAULT '[]'::jsonb,
    completed_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    first_attempt_correct JSONB NOT NULL DEFAULT '[]'::jsonb,
    required_retry_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    batch_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    total_attempts INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    session_status TEXT NOT NULL DEFAULT 'in_progress' CHECK (session_status IN ('in_progress', 'completed', 'abandoned')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_learning_sessions_user ON public.learning_sessions(user_id, session_status);
CREATE INDEX IF NOT EXISTS idx_learning_sessions_chapter ON public.learning_sessions(chapter_id);

DROP TRIGGER IF EXISTS trg_learning_sessions_updated_at ON public.learning_sessions;
CREATE TRIGGER trg_learning_sessions_updated_at
    BEFORE UPDATE ON public.learning_sessions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 6. LEARNING ATTEMPTS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.learning_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES public.learning_sessions(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
    selected_answer TEXT,
    is_correct BOOLEAN,
    attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_learning_attempts_user ON public.learning_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_learning_attempts_session ON public.learning_attempts(session_id);
CREATE INDEX IF NOT EXISTS idx_learning_attempts_question ON public.learning_attempts(question_id);

-- =============================================================================
-- 7. EXAMS (Real Exam Sessions with Server-Side Timestamps)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.exams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    exam_title TEXT NOT NULL,
    exam_mode TEXT NOT NULL DEFAULT 'custom' CHECK (exam_mode IN ('100_q', 'all_mcq', '150_q', 'full_syllabus', 'chapter_wise', 'custom')),
    chapter_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    include_descriptive BOOLEAN NOT NULL DEFAULT FALSE,
    total_questions INTEGER NOT NULL CHECK (total_questions > 0),
    current_question_index INTEGER NOT NULL DEFAULT 0 CHECK (current_question_index >= 0),
    duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
    start_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    end_time TIMESTAMPTZ NOT NULL,
    remaining_time INTEGER NOT NULL CHECK (remaining_time >= 0),
    exam_status TEXT NOT NULL DEFAULT 'in_progress' CHECK (exam_status IN ('in_progress', 'submitted', 'expired')),
    score NUMERIC(8,2),
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exams_user_status ON public.exams(user_id, exam_status);
CREATE INDEX IF NOT EXISTS idx_exams_created_at ON public.exams(created_at DESC);

DROP TRIGGER IF EXISTS trg_exams_updated_at ON public.exams;
CREATE TRIGGER trg_exams_updated_at
    BEFORE UPDATE ON public.exams
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 8. EXAM QUESTIONS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.exam_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
    question_order INTEGER NOT NULL CHECK (question_order >= 0),
    selected_answer TEXT,
    is_visited BOOLEAN NOT NULL DEFAULT FALSE,
    is_answered BOOLEAN NOT NULL DEFAULT FALSE,
    is_marked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
    marks_awarded NUMERIC(6,2),
    evaluation_status TEXT NOT NULL DEFAULT 'pending' CHECK (evaluation_status IN ('pending', 'auto_correct', 'auto_wrong', 'manual_review', 'unanswered')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_exam_question UNIQUE (exam_id, question_id),
    CONSTRAINT uq_exam_order UNIQUE (exam_id, question_order)
);

CREATE INDEX IF NOT EXISTS idx_exam_questions_exam_id ON public.exam_questions(exam_id);

-- =============================================================================
-- 9. EXAM RESULTS (Immutable snapshot created on submission by backend)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.exam_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL UNIQUE REFERENCES public.exams(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    total_marks NUMERIC(8,2) NOT NULL DEFAULT 0,
    obtained_marks NUMERIC(8,2) NOT NULL DEFAULT 0,
    pending_manual_marks NUMERIC(8,2) NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    wrong_count INTEGER NOT NULL DEFAULT 0,
    unanswered_count INTEGER NOT NULL DEFAULT 0,
    manual_review_count INTEGER NOT NULL DEFAULT 0,
    percentage NUMERIC(5,2) NOT NULL DEFAULT 0,
    chapter_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exam_results_user ON public.exam_results(user_id, submitted_at DESC);

-- =============================================================================
-- 10. SAFE STUDENT VIEW (Hides answer keys from direct client queries)
-- =============================================================================
CREATE OR REPLACE VIEW public.exam_questions_safe AS
SELECT
    eq.id,
    eq.exam_id,
    eq.question_id,
    eq.question_order,
    eq.selected_answer,
    eq.is_visited,
    eq.is_answered,
    eq.is_marked_for_review,
    q.chapter_id,
    q.question_number,
    q.question_type,
    q.marks,
    q.question_text,
    q.options
FROM public.exam_questions eq
JOIN public.questions q ON q.id = eq.question_id;

-- =============================================================================
-- 11. ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extraction_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_results ENABLE ROW LEVEL SECURITY;

-- PROFILES: Students read own profile; cannot change own role. Admins read all.
CREATE POLICY "profiles_select_own_or_admin"
    ON public.profiles FOR SELECT
    USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "profiles_update_own_non_role"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id AND role = (SELECT role FROM public.profiles WHERE id = auth.uid()));

-- CHAPTERS: Authenticated users read published; Admins manage all.
CREATE POLICY "chapters_select_published_or_admin"
    ON public.chapters FOR SELECT
    USING ((auth.role() = 'authenticated' AND is_published = TRUE) OR public.is_admin());

CREATE POLICY "chapters_admin_all"
    ON public.chapters FOR ALL
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- QUESTIONS: Direct client access restricted to admins ONLY so answer keys stay hidden!
-- Students receive questions strictly via the FastAPI backend API.
CREATE POLICY "questions_admin_all"
    ON public.questions FOR ALL
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- EXTRACTION REPORTS: Admins only
CREATE POLICY "extraction_reports_admin_read"
    ON public.extraction_reports FOR SELECT
    USING (public.is_admin());

-- LEARNING SESSIONS: Strictly own rows (Admin read-only for monitoring)
CREATE POLICY "learning_sessions_select_own_or_admin"
    ON public.learning_sessions FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "learning_sessions_insert_own"
    ON public.learning_sessions FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "learning_sessions_update_own"
    ON public.learning_sessions FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- LEARNING ATTEMPTS: Own rows only (Admin read-only)
CREATE POLICY "learning_attempts_select_own_or_admin"
    ON public.learning_attempts FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

-- EXAMS: Students read own exams; mutations handled through backend service role
CREATE POLICY "exams_select_own_or_admin"
    ON public.exams FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

-- EXAM QUESTIONS: Students read own exam questions (marks_awarded hidden in API until submit)
CREATE POLICY "exam_questions_select_own_or_admin"
    ON public.exam_questions FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.exams e
            WHERE e.id = exam_questions.exam_id
              AND (e.user_id = auth.uid() OR public.is_admin())
        )
    );

-- EXAM RESULTS: Students can READ own results ONLY; CANNOT insert/update/delete marks!
CREATE POLICY "exam_results_select_own_or_admin"
    ON public.exam_results FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());
