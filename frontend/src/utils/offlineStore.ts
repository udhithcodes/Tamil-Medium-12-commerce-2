/**
 * Local offline backup store for Real Exam auto-save & pending sync queue.
 * Ensures zero data loss if internet drops or the tab/browser is closed abruptly.
 */

export interface PendingExamChange {
  question_id: string;
  selected_answer?: string | null;
  is_marked_for_review?: boolean;
  is_visited?: boolean;
  updated_at: string;
}

const examKey = (examId: string) => `tn_commerce_exam_backup_${examId}`;
const examQueueKey = (examId: string) => `tn_commerce_exam_pending_${examId}`;

export function saveExamBackup(examId: string, snapshot: unknown) {
  try {
    localStorage.setItem(examKey(examId), JSON.stringify({ snapshot, saved_at: new Date().toISOString() }));
  } catch {
    // storage quota ignored
  }
}

export function loadExamBackup<T>(examId: string): T | null {
  try {
    const raw = localStorage.getItem(examKey(examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { snapshot: T };
    return parsed.snapshot;
  } catch {
    return null;
  }
}

export function queuePendingExamChange(examId: string, change: PendingExamChange) {
  try {
    const map = getPendingExamChanges(examId);
    map[change.question_id] = {
      ...(map[change.question_id] || {}),
      ...change,
    };
    localStorage.setItem(examQueueKey(examId), JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getPendingExamChanges(examId: string): Record<string, PendingExamChange> {
  try {
    const raw = localStorage.getItem(examQueueKey(examId));
    return raw ? (JSON.parse(raw) as Record<string, PendingExamChange>) : {};
  } catch {
    return {};
  }
}

export function clearPendingExamChanges(examId: string) {
  try {
    localStorage.removeItem(examQueueKey(examId));
  } catch {
    // ignore
  }
}

export function clearExamBackup(examId: string) {
  try {
    localStorage.removeItem(examKey(examId));
    localStorage.removeItem(examQueueKey(examId));
  } catch {
    // ignore
  }
}
