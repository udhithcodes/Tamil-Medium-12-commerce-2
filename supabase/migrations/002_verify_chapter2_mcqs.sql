-- =============================================================================
-- Migration: 002_verify_chapter2_mcqs.sql
-- Completes Chapter 2 MCQ Q3 and Q5 verified answer keys from source PDF Page 5
-- (Total verified MCQs: 140, Grand Total verified questions: 403)
-- =============================================================================

BEGIN;

UPDATE public.questions q
SET
  correct_answer = 'அ',
  answer_text = 'அ). ஒருங்கிணைத்தல்',
  is_verified = TRUE,
  needs_review = FALSE,
  review_note = NULL,
  is_published = TRUE
FROM public.chapters c
WHERE q.chapter_id = c.id
  AND c.chapter_number = 2
  AND q.question_type = 'mcq'
  AND q.question_number = '3';

UPDATE public.questions q
SET
  correct_answer = 'அ',
  answer_text = 'அ). செயலூக்கமளித்தல்',
  is_verified = TRUE,
  needs_review = FALSE,
  review_note = NULL,
  is_published = TRUE
FROM public.chapters c
WHERE q.chapter_id = c.id
  AND c.chapter_number = 2
  AND q.question_type = 'mcq'
  AND q.question_number = '5';

UPDATE public.extraction_reports
SET
  verified_questions = 403,
  flagged_for_review = 9
WHERE total_questions = 403;

COMMIT;
