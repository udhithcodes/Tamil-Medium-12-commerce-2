export type QuestionType = 'mcq' | 'very_short' | 'short' | 'long' | 'other';
export type ShuffleMode = 'original' | 'mix_questions' | 'mix_options' | 'mix_both';

export interface QuestionOption {
  key: string;
  text: string;
  display_key?: string;
}

export interface Interactive2MBlankSegment {
  type: 'text' | 'blank' | 'list_item';
  content?: string;
  blank_index?: number;
}

export interface Interactive2MChipOption {
  id: string;
  text: string;
}

export interface Interactive2MHint {
  summary: string;
  clues: string[];
}

export interface Interactive2MSpec {
  template_kind: 'list' | 'sentence';
  evaluation_mode: 'ordered' | 'unordered';
  segments: Interactive2MBlankSegment[];
  blank_count: number;
  options: Interactive2MChipOption[];
  hints?: Interactive2MHint;
}

export interface InteractiveFeedbackDetail {
  evaluation_mode: 'ordered' | 'unordered';
  is_correct: boolean;
  items?: Array<{
    blank_number: number;
    placed: string;
    expected: string;
    is_correct: boolean;
  }>;
  correct_picks?: string[];
  wrong_picks?: string[];
  missing_expected?: string[];
}

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  role: 'student' | 'admin';
  created_at?: string | null;
}

export interface ChapterSummary {
  id: string;
  chapter_number: number;
  tamil_title: string;
  source_pages?: string | null;
  display_order: number;
  total_questions: number;
  verified_total_questions?: number;
  completed_questions: number;
  remaining_questions: number;
  progress_percent: number;
  breakdown: {
    mcq: number;
    very_short: number;
    short: number;
    long: number;
    other: number;
  };
  verified_breakdown?: {
    mcq: number;
    very_short: number;
    short: number;
    long: number;
    other: number;
  };
}

export interface ActiveLearningSessionSummary {
  id: string;
  chapter_title: string;
  question_types?: QuestionType[];
  mode: 'standard' | 'incorrect_only' | 'interactive_2m' | 'match_following';
  shuffle_mode: ShuffleMode;
  learning_flow: 'batch_5' | 'mcq_rounds';
  total_questions: number;
  total_batches: number;
  current_batch: number;
  round_number: number;
  round_total_questions: number;
  round_answered_count: number;
  round_current_index: number;
  round_correct_count: number;
  round_wrong_count: number;
  retry_queue_count: number;
  completed_count: number;
  progress_percent: number;
}

export interface DashboardProgress {
  total_chapters: number;
  total_questions: number;
  completed_unique_questions: number;
  remaining_questions: number;
  total_answered_attempts: number;
  correct_answers: number;
  wrong_answers: number;
  overall_learning_percentage: number;
  total_exams_taken: number;
  average_exam_percentage: number;
  has_active_exam: boolean;
  active_exam_id: string | null;
  active_exam_title: string | null;
  has_active_learning: boolean;
  active_learning_id: string | null;
  unfinished_learning_count?: number;
  active_learning_summary?: ActiveLearningSessionSummary | null;
  chapter_progress: Array<{
    chapter_id: string;
    chapter_number: number;
    tamil_title: string;
    total_questions: number;
    completed_questions: number;
    remaining_questions: number;
    progress_percent: number;
  }>;
  recent_activity: Array<{
    type: 'learning' | 'exam';
    id: string;
    title: string;
    status: string;
    completed?: number;
    total?: number;
    score?: number | null;
    total_marks?: number | null;
    percentage?: number | null;
    timestamp: string | null;
  }>;
}

export interface LearningQuestion {
  id: string;
  chapter_id: string;
  chapter_number: number | null;
  chapter_title: string;
  question_number: string;
  question_type: QuestionType;
  marks: number;
  question_text: string;
  options?: QuestionOption[] | null;
  answer_points?: string[] | null;
  easy_answer_text?: string | null;
  reading_answer_text?: string | null;
  interactive_2m?: Interactive2MSpec | null;
  source_page?: number | null;
  is_verified: boolean;
  needs_review?: boolean;
  review_note?: string | null;
}

export interface LearningRoundWrongItem {
  question_id: string;
  chapter_number: number | null;
  question_number: string;
  question_text: string;
}

export interface LearningRoundSummary {
  round_number: number;
  total_in_round: number;
  correct_in_round: number;
  wrong_in_round: number;
  overall_completed: number;
  overall_total: number;
  accuracy_percent: number;
  wrong_questions: LearningRoundWrongItem[];
  next_round_number: number | null;
  next_round_count: number;
  session_completed: boolean;
}

export interface LearningMatchQuestionHint {
  summary: string;
  clues: string[];
}

export interface LearningMatchQuestionItem {
  question_id: string;
  order_in_batch: number;
  chapter_number: number | null;
  question_number: string;
  question_type: QuestionType;
  marks: number;
  question_text: string;
  is_matched?: boolean;
  matched_answer_key?: string | null;
  hint?: LearningMatchQuestionHint | null;
}

export interface LearningMatchAnswerItem {
  answer_key: string;
  label: string;
  answer_text: string;
  is_matched?: boolean;
}

export interface LearningPendingBatchMatch {
  batch_number: number;
  round_number?: number;
  total_pairs: number;
  matched_count?: number;
  matched_qids?: string[];
  matched_answer_keys?: string[];
  wrong_qids?: string[];
  wrong_attempts_count?: number;
  total_match_attempts?: number;
  match_attempts: number;
  questions: LearningMatchQuestionItem[];
  shuffled_answers: LearningMatchAnswerItem[];
}

export interface LearningMatchAttemptResult {
  is_correct: boolean;
  question_id: string;
  answer_key: string;
  completed_round_number: number;
  wrong_attempts_count: number;
  total_match_attempts: number;
  round_completed: boolean;
  round_has_errors: boolean;
  retry_round_started: boolean;
  retry_question_count: number;
  batch_unlocked_next: boolean;
  session_completed: boolean;
  session: LearningSessionState;
}

export interface LearningMatchPairResult {
  question_id: string;
  answer_key: string;
  is_correct: boolean;
}

export interface LearningMatchValidationResult {
  all_correct: boolean;
  batch_number: number;
  correct_count: number;
  total_pairs: number;
  match_attempts: number;
  pair_results: LearningMatchPairResult[];
  batch_unlocked_next: boolean;
  session_completed: boolean;
  session: LearningSessionState;
}

export interface LearningSessionState {
  id: string;
  user_id: string;
  chapter_id: string | null;
  chapter_ids: string[];
  chapter_title: string;
  question_types: QuestionType[];
  mode: 'standard' | 'incorrect_only' | 'interactive_2m' | 'match_following';
  shuffle_mode?: ShuffleMode;
  learning_flow?: 'batch_5' | 'mcq_rounds';
  session_status: 'in_progress' | 'completed' | 'abandoned';
  total_questions: number;
  total_batches: number;
  batch_size: number;
  current_batch: number;
  batch_question_ids: string[];
  batch_completed_ids: string[];
  in_retry_phase: boolean;
  pending_batch_match?: LearningPendingBatchMatch | null;
  round_number?: number;
  round_total_questions?: number;
  round_answered_count?: number;
  round_current_index?: number;
  round_correct_count?: number;
  round_wrong_count?: number;
  pending_round_summary?: LearningRoundSummary | null;
  retry_queue: string[];
  completed_questions: string[];
  completed_count: number;
  first_attempt_correct_count: number;
  required_retry_count: number;
  total_attempts: number;
  progress_percent: number;
  current_question_id: string | null;
  current_question: LearningQuestion | null;
  version: number;
  updated_at: string | null;
}

export interface LearningPointCheckItem {
  point_index: number;
  point_text: string;
  status: 'yes' | 'no';
}

export interface LearningBatchSummaryItem {
  question_id: string;
  order_in_batch: number;
  question_number: string;
  question_type: QuestionType;
  marks: number;
  question_text: string;
  is_correct: boolean;
  attempt_number: number;
  is_point_check: boolean;
  yes_count: number;
  no_count: number;
  total_points: number;
  points: LearningPointCheckItem[] | null;
}

export interface LearningBatchSummary {
  batch_number: number;
  total_questions: number;
  correct_questions_count: number;
  incorrect_questions_count: number;
  total_yes_points: number;
  total_no_points: number;
  has_retry_questions: boolean;
  retry_count: number;
  batch_unlocked_next: boolean;
  session_completed: boolean;
  items: LearningBatchSummaryItem[];
}

export interface LearningAnswerFeedback {
  is_correct: boolean;
  attempt_number: number;
  correct_answer: string | null;
  answer_text: string | null;
  explanation: string | null;
  interactive_feedback?: InteractiveFeedbackDetail | null;
  added_to_retry_queue: boolean;
  batch_completed: number | null;
  batch_unlocked_next: boolean;
  session_completed: boolean;
  batch_summary?: LearningBatchSummary | null;
  round_summary?: LearningRoundSummary | null;
  session: LearningSessionState;
}

export interface LearningResultSummary {
  session_id: string;
  session_status: string;
  total_questions: number;
  completed_questions: number;
  first_attempt_correct: number;
  questions_requiring_retries: number;
  total_attempts: number;
  accuracy_percentage: number;
  completed_chapters: Array<{ id: string; chapter_number: number; tamil_title: string }>;
  remaining_chapters: Array<{ id: string; chapter_number: number; tamil_title: string }>;
  chapter_id?: string | null;
  chapter_ids: string[];
  question_types?: QuestionType[];
  mode?: 'standard' | 'incorrect_only' | 'interactive_2m' | 'match_following';
  shuffle_mode?: ShuffleMode;
}

export interface ExamAvailability {
  mcq_only_count: number;
  descriptive_count: number;
  total_mixed_count: number;
  by_type: Record<string, number>;
  can_start_100_mcq: boolean;
  can_start_150_mcq: boolean;
  can_start_100_mixed: boolean;
  can_start_150_mixed: boolean;
}

export interface ExamQuestionItem {
  question_id: string;
  question_order: number;
  chapter_id: string;
  chapter_number: number | null;
  chapter_title: string;
  question_number: string;
  question_type: QuestionType;
  marks: number;
  question_text: string;
  options?: QuestionOption[] | null;
  selected_answer: string | null;
  is_visited: boolean;
  is_answered: boolean;
  is_marked_for_review: boolean;
}

export interface ExamSessionState {
  id: string;
  user_id: string;
  exam_title: string;
  exam_mode: string;
  include_descriptive: boolean;
  total_questions: number;
  current_question_index: number;
  duration_seconds: number;
  start_time: string;
  end_time: string;
  server_time: string;
  remaining_time: number;
  exam_status: 'in_progress' | 'submitted' | 'expired';
  version: number;
  questions: ExamQuestionItem[];
}

export interface ExamResultDetail {
  exam_id: string;
  exam_title: string;
  exam_mode: string;
  exam_status: string;
  total_questions: number;
  total_marks: number;
  obtained_marks: number;
  pending_manual_marks: number;
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
  manual_review_count: number;
  percentage: number;
  submitted_at: string;
  chapter_breakdown: Array<{
    chapter_id: string;
    chapter_number: number;
    tamil_title: string;
    total_questions: number;
    total_marks: number;
    obtained_marks: number;
    correct: number;
    wrong: number;
    unanswered: number;
    manual_review: number;
  }>;
  questions_review: Array<{
    question_id: string;
    question_order: number;
    chapter_number: number | null;
    chapter_title: string;
    question_number: string;
    question_type: QuestionType;
    marks: number;
    question_text: string;
    options?: QuestionOption[] | null;
    selected_answer: string | null;
    correct_answer: string | null;
    answer_text: string | null;
    explanation: string | null;
    marks_awarded: number | null;
    evaluation_status: string;
    source_page?: number | null;
  }>;
}

export interface ExamHistoryItem {
  exam_id: string;
  exam_title: string;
  exam_mode: string;
  exam_status: string;
  total_questions: number;
  duration_seconds: number;
  remaining_time: number;
  start_time: string;
  submitted_at: string | null;
  total_marks: number | null;
  obtained_marks: number | null;
  pending_manual_marks: number;
  correct_count: number | null;
  wrong_count: number | null;
  unanswered_count: number | null;
  manual_review_count: number;
  percentage: number | null;
}

export interface AdminQuestion {
  id: string;
  chapter_id: string;
  chapter_number: number | null;
  chapter_title: string;
  question_number: string;
  question_type: QuestionType;
  marks: number;
  marks_basis: string;
  question_text: string;
  options?: QuestionOption[] | null;
  correct_answer: string | null;
  answer_text: string | null;
  explanation: string | null;
  source_page: number | null;
  is_verified: boolean;
  needs_review: boolean;
  review_note: string | null;
  is_published: boolean;
  updated_at?: string | null;
}

export type DescriptiveQuestionType = 'very_short' | 'short' | 'long';

export interface DescriptiveQuestionBankItem {
  id: string;
  chapter_id: string;
  chapter_number: number | null;
  chapter_title: string;
  question_number: string;
  question_type: DescriptiveQuestionType;
  marks: number;
  question_text: string;
  answer_text: string | null;
  easy_answer_text: string | null;
  source_page: number | null;
}

export interface DescriptiveQuestionBankResponse {
  question_type: DescriptiveQuestionType;
  answers_locked: boolean;
  counts: Record<DescriptiveQuestionType, number>;
  total: number;
  questions: DescriptiveQuestionBankItem[];
}
