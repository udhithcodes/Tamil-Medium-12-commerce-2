import type { QuestionType, ShuffleMode } from '../types';

export const SHUFFLE_MODE_LABELS: Record<ShuffleMode, { title: string; sub: string }> = {
  original: {
    title: 'Original Order (Default)',
    sub: 'Textbook chapter order & original option order',
  },
  mix_questions: {
    title: 'Mix Questions',
    sub: 'Randomize question order; keep original option order',
  },
  mix_options: {
    title: 'Mix Answer Options',
    sub: 'Keep textbook question order; randomize answer options',
  },
  mix_both: {
    title: 'Mix Both',
    sub: 'Randomize both question order and answer options',
  },
};

export function clearLearningSessionDrafts(sessionIds: string[]): void {
  for (const id of sessionIds) {
    try {
      localStorage.removeItem(`tn_learning_draft_${id}`);
      const matchPrefix = `tn_learning_match_${id}_b`;
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(matchPrefix)) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // ignore storage access errors
    }
  }
}

export interface LearningSessionSummaryLike {
  chapter_title: string;
  question_types?: QuestionType[];
  mode: 'standard' | 'incorrect_only' | 'interactive_2m' | 'match_following';
  shuffle_mode?: ShuffleMode;
  learning_flow?: 'batch_5' | 'mcq_rounds';
  total_questions: number;
  total_batches: number;
  current_batch: number;
  round_number?: number;
  round_total_questions?: number;
  round_answered_count?: number;
  completed_count: number;
  progress_percent: number;
}

export function getInteractiveBadgeLabel(questionTypes?: QuestionType[]): string {
  const has2M = questionTypes?.includes('very_short');
  const has3M = questionTypes?.includes('short');
  if (has2M && has3M) return 'Interactive 2M & 3M';
  if (has3M) return 'Interactive 3-Marks';
  return 'Interactive 2-Marks';
}

export function getMatchBadgeLabel(questionTypes?: QuestionType[]): string {
  const has2M = questionTypes?.includes('very_short');
  const has3M = questionTypes?.includes('short');
  if (has2M && has3M) return 'Match 2M & 3M';
  if (has3M) return 'Match 3-Marks';
  return 'Match 2-Marks';
}

export function formatLearningProgressText(s: LearningSessionSummaryLike): string {
  if (s.learning_flow === 'mcq_rounds') {
    return `Round ${s.round_number || s.current_batch} (${s.round_answered_count ?? 0}/${s.round_total_questions ?? s.total_questions
      }) • Mastered: ${s.completed_count}/${s.total_questions} (${s.progress_percent}%)`;
  }
  return `Batch ${s.current_batch}/${s.total_batches} • Completed: ${s.completed_count}/${s.total_questions} (${s.progress_percent}%)`;
}

export function formatLearningConfirmDetails(s: LearningSessionSummaryLike): string {
  const tags: string[] = [s.chapter_title];
  if (s.mode === 'interactive_2m') tags.push(getInteractiveBadgeLabel(s.question_types));
  if (s.mode === 'match_following') tags.push(getMatchBadgeLabel(s.question_types));
  if (s.shuffle_mode && s.shuffle_mode !== 'original') {
    tags.push(SHUFFLE_MODE_LABELS[s.shuffle_mode]?.title || s.shuffle_mode);
  }
  return `${tags.join(' • ')} — ${formatLearningProgressText(s)}`;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, { ta: string; en: string; marks: number }> = {
  mcq: { ta: 'Multiple Choice (MCQ)', en: 'MCQ', marks: 1 },
  very_short: { ta: 'Very Short Answer', en: 'Very Short', marks: 2 },
  short: { ta: 'Short Answer', en: 'Short Answer', marks: 3 },
  long: { ta: 'Long Answer', en: 'Long Answer', marks: 5 },
  other: { ta: 'Other Question', en: 'Other', marks: 1 },
};

export function formatTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
