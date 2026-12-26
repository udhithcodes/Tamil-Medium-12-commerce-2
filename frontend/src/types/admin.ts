import type { QuestionType, ShuffleMode } from './index';

export interface AdminOverview {
  total_chapters: number;
  total_questions: number;
  verified_questions: number;
  unverified_questions: number;
  published_questions: number;
  flagged_for_review: number;
  total_students: number;
  total_exams: number;
  exams_pending_manual_grading: number;
  completed_exams: number;
  in_progress_exams: number;
  student_exams_started: number;
  student_exams_completed: number;
  average_exam_score: number | null;
  total_learning_attempts: number;
  learning_accuracy_percentage: number | null;
  active_students_7d: number;
}

export interface CategoryProgressStat {
  completed: number;
  total: number;
  percentage: number;
}

export interface AdminRecentExamSummary {
  exam_id: string;
  exam_title: string;
  exam_mode: string;
  exam_status: string;
  total_questions: number;
  obtained_marks: number;
  total_marks: number;
  pending_manual_marks: number;
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
  manual_review_count: number;
  percentage: number;
  submitted_at: string;
}

export interface AdminStudentSummary {
  id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  joined_at: string | null;
  last_active_at: string | null;
  completed_questions: number;
  total_questions: number;
  learning_percentage: number;
  category_progress: Record<'mcq' | 'very_short' | 'short' | 'long', CategoryProgressStat>;
  chapters_started: number;
  chapters_completed: number;
  total_chapters: number;
  learning_sessions_total: number;
  learning_sessions_completed: number;
  learning_sessions_in_progress: number;
  retry_queue_pending: number;
  total_learning_attempts: number;
  correct_learning_attempts: number;
  wrong_learning_attempts: number;
  learning_accuracy_percentage: number | null;
  first_attempt_accuracy_percentage: number | null;
  exams_started: number;
  exams_completed: number;
  exams_in_progress: number;
  exams_expired: number;
  exams_taken: number;
  latest_exam_percentage: number | null;
  latest_exam_title: string | null;
  latest_exam_at: string | null;
  best_exam_percentage: number | null;
  average_exam_percentage: number | null;
  pending_manual_exams: number;
  exams: AdminRecentExamSummary[];
}

export interface AdminRealExamAttempt {
  exam_id: string;
  exam_title: string;
  exam_mode: string;
  include_descriptive: boolean;
  exam_status: 'in_progress' | 'submitted' | 'expired' | string;
  is_timed_out: boolean;
  total_questions: number;
  duration_seconds: number;
  remaining_time: number;
  time_taken_seconds: number;
  start_time: string;
  submitted_at: string | null;
  has_result: boolean;
  total_marks: number | null;
  obtained_marks: number | null;
  pending_manual_marks: number;
  correct_count: number | null;
  wrong_count: number | null;
  unanswered_count: number | null;
  manual_review_count: number;
  percentage: number | null;
  chapters_tested_count: number;
}

export interface AdminLearningSessionItem {
  id: string;
  chapter_title: string;
  question_types: QuestionType[];
  mode: 'standard' | 'incorrect_only' | 'interactive_2m' | 'match_following';
  shuffle_mode: ShuffleMode;
  learning_flow: 'batch_5' | 'mcq_rounds';
  total_questions: number;
  total_batches: number;
  current_batch: number;
  round_number: number;
  round_total_questions: number;
  round_answered_count: number;
  retry_queue_count: number;
  completed_count: number;
  progress_percent: number;
  session_status: 'in_progress' | 'completed' | 'abandoned' | string;
  total_attempts: number;
  first_attempt_correct_count: number;
  required_retry_count: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface AdminStudentChapterStat {
  chapter_id: string;
  chapter_number: number;
  tamil_title: string;
  total_questions: number;
  completed_questions: number;
  remaining_questions: number;
  learning_percent: number;
  exam_questions_seen: number;
  exam_correct: number;
  exam_wrong: number;
  exam_unanswered: number;
  exam_accuracy_percent: number | null;
}

export interface AdminStudentDetail {
  student: AdminStudentSummary;
  real_exams: AdminRealExamAttempt[];
  learning_sessions: AdminLearningSessionItem[];
  chapter_progress: AdminStudentChapterStat[];
  recent_activity: Array<{
    type: 'learning' | 'exam';
    id: string;
    title: string;
    subtitle: string;
    status: string;
    timestamp: string | null;
  }>;
}
