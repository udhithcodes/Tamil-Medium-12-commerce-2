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
    const existing = map[change.question_id];
    map[change.question_id] = {
      question_id: change.question_id,
      ...(existing?.selected_answer !== undefined ? { selected_answer: existing.selected_answer } : {}),
      ...(existing?.is_marked_for_review !== undefined
        ? { is_marked_for_review: existing.is_marked_for_review }
        : {}),
      ...(existing?.is_visited !== undefined ? { is_visited: existing.is_visited } : {}),
      ...(change.selected_answer !== undefined ? { selected_answer: change.selected_answer } : {}),
      ...(change.is_marked_for_review !== undefined
        ? { is_marked_for_review: change.is_marked_for_review }
        : {}),
      ...(change.is_visited !== undefined ? { is_visited: change.is_visited } : {}),
      updated_at: change.updated_at,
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

export function removeSyncedExamChanges(examId: string, syncedItems: PendingExamChange[]) {
  try {
    const map = getPendingExamChanges(examId);
    let remaining = 0;
    for (const item of syncedItems) {
      const current = map[item.question_id];
      if (current && current.updated_at === item.updated_at) {
        delete map[item.question_id];
      }
    }
    remaining = Object.keys(map).length;
    if (remaining === 0) {
      localStorage.removeItem(examQueueKey(examId));
    } else {
      localStorage.setItem(examQueueKey(examId), JSON.stringify(map));
    }
  } catch {
    // ignore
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
