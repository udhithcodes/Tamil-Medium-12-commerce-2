import type { QuestionType } from '../types';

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
