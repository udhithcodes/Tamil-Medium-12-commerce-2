import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Flag,
  Grid,
  Loader2,
  Send,
  Wifi,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { ExamQuestionItem, ExamSessionState } from '../types';
import { formatTimer, QUESTION_TYPE_LABELS } from '../utils/format';
import {
  clearExamBackup,
  getPendingExamChanges,
  loadExamBackup,
  queuePendingExamChange,
  removeSyncedExamChanges,
  saveExamBackup,
} from '../utils/offlineStore';

export const RealExamTakePage: React.FC = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [exam, setExam] = useState<ExamSessionState | null>(null);
  const [questions, setQuestions] = useState<ExamQuestionItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [savingState, setSavingState] = useState<'saved' | 'saving' | 'offline'>('saved');
  const [online, setOnline] = useState(navigator.onLine);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const versionRef = useRef<number>(1);
  const endTimeMsRef = useRef<number>(0);
  const serverOffsetMsRef = useRef<number>(0);
  const currentIndexRef = useRef<number>(0);
  const submittingRef = useRef<boolean>(false);
  const inFlightSyncRef = useRef<Promise<boolean> | null>(null);
  const needsResyncRef = useRef<boolean>(false);
  const syncTimerRef = useRef<number | null>(null);

  currentIndexRef.current = currentIndex;

  /**
   * Serialized single-flight sync loop: prevents parallel answer requests from
   * racing each other and ensures no pending answer is cleared unless its exact
   * timestamped snapshot was confirmed saved by the backend.
   */
  const syncPendingChanges = useCallback(async (): Promise<boolean> => {
    if (!examId) return true;
    if (inFlightSyncRef.current) {
      needsResyncRef.current = true;
      return inFlightSyncRef.current;
    }

    const runLoop = async (): Promise<boolean> => {
      let allSynced = true;
      do {
        needsResyncRef.current = false;
        const pendingMap = getPendingExamChanges(examId);
        const items = Object.values(pendingMap);
        if (items.length === 0) {
          setSavingState(navigator.onLine ? 'saved' : 'offline');
          break;
        }
        if (!navigator.onLine) {
          setSavingState('offline');
          allSynced = false;
          break;
        }

        try {
          setSavingState('saving');
          const res = await apiRequest<{
            saved: boolean;
            version: number;
            remaining_time: number;
            exam_status: string;
          }>(`/api/exams/${examId}/autosave`, {
            method: 'POST',
            body: JSON.stringify({
              current_question_index: currentIndexRef.current,
              items,
              expected_version: versionRef.current,
            }),
          });

          if (res.exam_status !== 'in_progress') {
            clearExamBackup(examId);
            navigate(`/exam/results/${examId}`, { replace: true });
            return true;
          }

          if (!res.saved) {
            setSavingState('offline');
            allSynced = false;
            break;
          }

          versionRef.current = res.version;
          removeSyncedExamChanges(examId, items);
          const stillPending = Object.keys(getPendingExamChanges(examId)).length > 0;
          setSavingState(stillPending ? 'saving' : 'saved');
          if (stillPending) {
            needsResyncRef.current = true;
          }
        } catch {
          setSavingState('offline');
          allSynced = false;
          break;
        }
      } while (needsResyncRef.current);

      inFlightSyncRef.current = null;
      return allSynced;
    };

    const promise = runLoop();
    inFlightSyncRef.current = promise;
    return promise;
  }, [examId, navigate]);

  const scheduleSync = useCallback(
    (delayMs = 0) => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      if (!navigator.onLine) {
        setSavingState('offline');
        return;
      }
      if (delayMs <= 0) {
        void syncPendingChanges();
      } else {
        setSavingState('saving');
        syncTimerRef.current = window.setTimeout(() => {
          syncTimerRef.current = null;
          void syncPendingChanges();
        }, delayMs);
      }
    },
    [syncPendingChanges]
  );

  const handleFinalSubmit = useCallback(
    async (isAutoExpire = false) => {
      if (!examId || submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);

      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }

      try {
        const synced = await syncPendingChanges();
        const remainingPending = Object.values(getPendingExamChanges(examId));

        if (!synced && !isAutoExpire && !navigator.onLine) {
          setSubmitError(
            `${remainingPending.length} answer(s) are still saved only on this device. Reconnect to the internet and tap Confirm Submit again.`
          );
          setSubmitting(false);
          submittingRef.current = false;
          return;
        }

        // Send any remaining queued changes atomically in the submit payload as well
        await apiRequest(`/api/exams/${examId}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            current_question_index: currentIndexRef.current,
            items: remainingPending,
          }),
        });
        clearExamBackup(examId);
        navigate(`/exam/results/${examId}`, { replace: true });
      } catch (err) {
        const msg = (err as Error).message || 'Failed to submit examination.';
        setSubmitError(msg);
        if (isAutoExpire) setError(msg);
        setSubmitting(false);
        submittingRef.current = false;
      }
    },
    [examId, navigate, syncPendingChanges]
  );

  useEffect(() => {
    if (!examId) return;
    let active = true;
    apiRequest<ExamSessionState>(`/api/exams/${examId}`)
      .then((data) => {
        if (!active) return;
        if (data.exam_status !== 'in_progress') {
          clearExamBackup(examId);
          navigate(`/exam/results/${examId}`, { replace: true });
          return;
        }
        const pending = getPendingExamChanges(examId);
        const mergedQuestions = data.questions.map((q) => {
          const p = pending[q.question_id];
          if (!p) return q;
          return {
            ...q,
            selected_answer: p.selected_answer !== undefined ? p.selected_answer : q.selected_answer,
            is_answered:
              p.selected_answer !== undefined
                ? Boolean((p.selected_answer || '').trim())
                : q.is_answered,
            is_marked_for_review:
              p.is_marked_for_review !== undefined
                ? p.is_marked_for_review
                : q.is_marked_for_review,
            is_visited: p.is_visited !== undefined ? p.is_visited : q.is_visited,
          };
        });

        setExam(data);
        setQuestions(mergedQuestions);
        setCurrentIndex(data.current_question_index || 0);
        versionRef.current = data.version;

        const serverMs = new Date(data.server_time).getTime();
        endTimeMsRef.current = new Date(data.end_time).getTime();
        serverOffsetMsRef.current = serverMs - Date.now();
        setRemainingSeconds(
          Math.max(0, Math.floor((endTimeMsRef.current - (Date.now() + serverOffsetMsRef.current)) / 1000))
        );
        saveExamBackup(examId, { ...data, questions: mergedQuestions });

        if (Object.keys(pending).length > 0) {
          void syncPendingChanges();
        }
      })
      .catch((err) => {
        const backup = loadExamBackup<ExamSessionState>(examId);
        if (backup) {
          const pending = getPendingExamChanges(examId);
          const mergedQuestions = backup.questions.map((q) => {
            const p = pending[q.question_id];
            if (!p) return q;
            return {
              ...q,
              selected_answer: p.selected_answer !== undefined ? p.selected_answer : q.selected_answer,
              is_answered:
                p.selected_answer !== undefined
                  ? Boolean((p.selected_answer || '').trim())
                  : q.is_answered,
              is_marked_for_review:
                p.is_marked_for_review !== undefined
                  ? p.is_marked_for_review
                  : q.is_marked_for_review,
              is_visited: p.is_visited !== undefined ? p.is_visited : q.is_visited,
            };
          });
          setExam(backup);
          setQuestions(mergedQuestions);
          setCurrentIndex(backup.current_question_index || 0);
          setSavingState('offline');
        } else {
          setError((err as Error).message);
        }
      })
      .finally(() => active && setLoading(false));

    return () => {
      active = false;
    };
  }, [examId, navigate, syncPendingChanges]);

  useEffect(() => {
    if (!exam || exam.exam_status !== 'in_progress') return;
    const interval = setInterval(() => {
      const estimatedServerNow = Date.now() + serverOffsetMsRef.current;
      const secs = Math.max(0, Math.floor((endTimeMsRef.current - estimatedServerNow) / 1000));
      setRemainingSeconds(secs);
      if (secs <= 0 && !submittingRef.current) {
        clearInterval(interval);
        void handleFinalSubmit(true);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [exam, handleFinalSubmit]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void syncPendingChanges();
    };
    const onOffline = () => {
      setOnline(false);
      setSavingState('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const periodic = setInterval(() => {
      if (!navigator.onLine || !examId || submittingRef.current) return;
      if (Object.keys(getPendingExamChanges(examId)).length > 0) {
        void syncPendingChanges();
      } else if (!inFlightSyncRef.current) {
        apiRequest<{ version: number; remaining_time: number; exam_status: string }>(
          `/api/exams/${examId}/autosave`,
          {
            method: 'POST',
            body: JSON.stringify({
              current_question_index: currentIndexRef.current,
              items: [],
              expected_version: versionRef.current,
            }),
          }
        )
          .then((res) => {
            if (res.exam_status !== 'in_progress') {
              clearExamBackup(examId);
              navigate(`/exam/results/${examId}`, { replace: true });
            } else {
              versionRef.current = res.version;
            }
          })
          .catch(() => setSavingState('offline'));
      }
    }, 15000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(periodic);
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [examId, navigate, syncPendingChanges]);

  const queueChange = useCallback(
    (
      qId: string,
      patch: { selected_answer?: string | null; is_marked_for_review?: boolean; is_visited?: boolean },
      delayMs = 0
    ) => {
      if (!examId) return;
      queuePendingExamChange(examId, {
        question_id: qId,
        ...patch,
        updated_at: new Date().toISOString(),
      });
      scheduleSync(delayMs);
    },
    [examId, scheduleSync]
  );

  const navigateToQuestion = (targetIdx: number) => {
    if (targetIdx < 0 || targetIdx >= questions.length) return;
    setCurrentIndex(targetIdx);
    setPaletteOpen(false);
    const targetQ = questions[targetIdx];
    const wasVisited = targetQ.is_visited;
    setQuestions((prev) => {
      const copy = [...prev];
      copy[targetIdx] = { ...copy[targetIdx], is_visited: true };
      if (examId && exam) saveExamBackup(examId, { ...exam, current_question_index: targetIdx, questions: copy });
      return copy;
    });
    if (!wasVisited) {
      queueChange(targetQ.question_id, { is_visited: true }, 200);
    }
  };

  const handleSelectAnswer = (value: string) => {
    const q = questions[currentIndex];
    if (!q) return;
    setQuestions((prev) => {
      const copy = [...prev];
      copy[currentIndex] = {
        ...copy[currentIndex],
        selected_answer: value,
        is_answered: Boolean(value.trim()),
        is_visited: true,
      };
      if (examId && exam) saveExamBackup(examId, { ...exam, questions: copy });
      return copy;
    });
    // Immediate sync for MCQ taps; quick 350ms debounce while typing descriptive answers
    const delay = q.question_type === 'mcq' ? 0 : 350;
    queueChange(q.question_id, { selected_answer: value, is_visited: true }, delay);
  };

  const handleToggleReview = () => {
    const q = questions[currentIndex];
    if (!q) return;
    const nextFlag = !q.is_marked_for_review;
    setQuestions((prev) => {
      const copy = [...prev];
      copy[currentIndex] = { ...copy[currentIndex], is_marked_for_review: nextFlag, is_visited: true };
      if (examId && exam) saveExamBackup(examId, { ...exam, questions: copy });
      return copy;
    });
    queueChange(q.question_id, { is_marked_for_review: nextFlag, is_visited: true }, 0);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f5f9] gap-3 text-navy-900">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading examination...</span>
      </div>
    );
  }

  if (error && !exam) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f5f9] p-6">
        <div className="bg-white rounded-2xl p-8 border border-red-200 max-w-md w-full text-center">
          <p className="text-red-700 font-semibold mb-4">{error}</p>
          <button
            onClick={() => navigate('/dashboard')}
            className="px-5 py-2.5 rounded-xl bg-navy-800 text-white text-sm font-semibold"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!exam || questions.length === 0) return null;

  const q = questions[currentIndex];
  const answeredCount = questions.filter((item) => item.is_answered).length;
  const reviewCount = questions.filter((item) => item.is_marked_for_review).length;
  const unansweredVisitedCount = questions.filter(
    (item) => item.is_visited && !item.is_answered && !item.is_marked_for_review
  ).length;
  const notVisitedCount = questions.filter((item) => !item.is_visited).length;
  const lowTime = remainingSeconds <= 300;
  const typeInfo = QUESTION_TYPE_LABELS[q.question_type];

  return (
    <div className="min-h-screen bg-[#f3f5f9] flex flex-col overflow-x-hidden">
      {/* Dedicated Exam Top Bar (NO Learning Mode links) */}
      <header className="sticky top-0 z-30 bg-navy-900 text-white px-3 sm:px-6 py-2.5 sm:py-3 shadow-md">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="font-bold text-xs sm:text-base truncate">{exam.exam_title}</h1>
            <div className="text-[11px] text-navy-200 flex items-center gap-2 sm:gap-3 flex-wrap">
              <span className="hidden sm:inline truncate max-w-[160px]">Student: {user?.full_name}</span>
              <span className="hidden sm:inline">• Total: {exam.total_questions}</span>
              <span className="sm:hidden tabular-nums">
                Q {currentIndex + 1}/{exam.total_questions} • {answeredCount} ans
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                {online ? <Wifi className="w-3 h-3 text-emerald-400 shrink-0" /> : <WifiOff className="w-3 h-3 text-amber-300 shrink-0" />}
                {savingState === 'saving'
                  ? 'Saving...'
                  : savingState === 'offline'
                    ? 'Offline Backup'
                    : 'Saved'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`px-2.5 sm:px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 font-bold text-xs sm:text-base tabular-nums whitespace-nowrap ${
                lowTime ? 'bg-red-600 text-white animate-pulse' : 'bg-white/10 text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              {formatTimer(remainingSeconds)}
            </div>
            <button
              onClick={() => {
                setSubmitError(null);
                setShowSubmitModal(true);
              }}
              className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold flex items-center gap-1 shrink-0"
            >
              <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Submit
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-7xl w-full mx-auto p-3.5 sm:p-6 pb-20 sm:pb-8 grid lg:grid-cols-4 gap-4 sm:gap-6 items-start min-w-0">
        {/* Mobile Collapsible Question Palette Bar */}
        <div className="lg:hidden bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <button
            type="button"
            onClick={() => setPaletteOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-xs font-bold text-navy-900"
          >
            <span className="flex items-center gap-2">
              <Grid className="w-4 h-4 text-navy-700" />
              Question Palette ({answeredCount}/{exam.total_questions} Answered)
            </span>
            <span className="inline-flex items-center gap-1 text-navy-700">
              {paletteOpen ? 'Hide' : 'Show'}
              {paletteOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {paletteOpen && (
            <div className="mt-3 pt-3 border-t border-slate-100 space-y-3">
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <Legend color="bg-emerald-500" label={`Answered (${answeredCount})`} />
                <Legend color="bg-red-500" label={`Not Answered (${unansweredVisitedCount})`} />
                <Legend color="bg-amber-500" label={`Review (${reviewCount})`} />
                <Legend color="bg-slate-200" label={`Not Visited (${notVisitedCount})`} />
              </div>
              <div className="grid grid-cols-6 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {questions.map((item, idx) => {
                  const isCurr = idx === currentIndex;
                  let cls = 'bg-slate-100 text-slate-700 border-slate-200';
                  if (item.is_marked_for_review) {
                    cls = 'bg-amber-500 text-white border-amber-600';
                  } else if (item.is_answered) {
                    cls = 'bg-emerald-500 text-white border-emerald-600';
                  } else if (item.is_visited) {
                    cls = 'bg-red-500 text-white border-red-600';
                  }
                  return (
                    <button
                      key={item.question_id}
                      onClick={() => navigateToQuestion(idx)}
                      className={`h-8 rounded-lg border text-xs font-bold tabular-nums ${cls} ${
                        isCurr ? 'ring-2 ring-navy-900 ring-offset-1' : ''
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Question Area */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 shadow-sm space-y-5 sm:space-y-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 sm:pb-4 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="px-2.5 sm:px-3 py-1 rounded-lg bg-navy-900 text-white text-xs font-bold tabular-nums">
                Question {currentIndex + 1} / {exam.total_questions}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium">
                {typeInfo.ta}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 text-xs font-semibold">
                {q.marks} {q.marks === 1 ? 'Mark' : 'Marks'}
              </span>
            </div>
            <button
              onClick={handleToggleReview}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                q.is_marked_for_review
                  ? 'bg-amber-100 border-amber-400 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              {q.is_marked_for_review ? 'Marked for Review' : 'Mark for Review'}
            </button>
          </div>

          {/* PDF Tamil Question Text */}
          <h2 className="text-base sm:text-xl font-bold text-slate-900 leading-relaxed break-words">
            {q.question_text}
          </h2>

          {q.question_type === 'mcq' && q.options ? (
            <div className="space-y-2.5 sm:space-y-3">
              {q.options.map((opt) => {
                const selected = q.selected_answer === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSelectAnswer(opt.key)}
                    className={`w-full text-left p-3.5 sm:p-4 rounded-xl border-2 transition-all flex items-start gap-3 ${
                      selected
                        ? 'border-navy-700 bg-navy-50 text-navy-950'
                        : 'border-slate-200 hover:border-navy-300 bg-white'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 ${
                        selected ? 'bg-navy-800 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {opt.key}
                    </span>
                    <span className="pt-1 text-sm sm:text-base font-medium break-words min-w-0">
                      {opt.text}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                value={q.selected_answer || ''}
                onChange={(e) => handleSelectAnswer(e.target.value)}
                rows={q.question_type === 'long' ? 9 : 5}
                placeholder="Type your answer in Tamil here..."
                className="w-full p-4 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
              />
              <p className="text-xs text-slate-500">
                Descriptive answers are never auto-marked incorrect; they are sent for manual evaluation after submission.
              </p>
            </div>
          )}

          {/* Navigation Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t border-slate-100">
            <button
              disabled={currentIndex === 0}
              onClick={() => navigateToQuestion(currentIndex - 1)}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-xl border border-slate-300 text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span className="sm:hidden">Previous</span>
              <span className="hidden sm:inline">Previous Question</span>
            </button>

            {q.selected_answer && (
              <button
                onClick={() => handleSelectAnswer('')}
                className="text-xs text-slate-500 hover:text-red-600 underline order-last sm:order-none w-full sm:w-auto text-center py-1"
              >
                Clear Response
              </button>
            )}

            <button
              disabled={currentIndex === questions.length - 1}
              onClick={() => navigateToQuestion(currentIndex + 1)}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-40"
            >
              <span className="sm:hidden">Next</span>
              <span className="hidden sm:inline">Next Question</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>

        {/* Question Navigation Panel (Desktop Sidebar & Always-Available Summary) */}
        <aside className="hidden lg:block bg-white rounded-2xl border border-slate-200 p-5 shadow-sm lg:sticky lg:top-20 space-y-4">
          <h3 className="font-bold text-navy-900 text-sm">Question Navigation Panel</h3>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <Legend color="bg-emerald-500" label={`Answered (${answeredCount})`} />
            <Legend color="bg-red-500" label={`Not Answered (${unansweredVisitedCount})`} />
            <Legend color="bg-amber-500" label={`Review (${reviewCount})`} />
            <Legend color="bg-slate-200" label={`Not Visited (${notVisitedCount})`} />
          </div>

          <div className="grid grid-cols-5 gap-2 max-h-[380px] overflow-y-auto pr-1">
            {questions.map((item, idx) => {
              const isCurr = idx === currentIndex;
              let cls = 'bg-slate-100 text-slate-700 border-slate-200';
              if (item.is_marked_for_review) {
                cls = 'bg-amber-500 text-white border-amber-600';
              } else if (item.is_answered) {
                cls = 'bg-emerald-500 text-white border-emerald-600';
              } else if (item.is_visited) {
                cls = 'bg-red-500 text-white border-red-600';
              }
              return (
                <button
                  key={item.question_id}
                  onClick={() => navigateToQuestion(idx)}
                  className={`h-9 rounded-lg border text-xs font-bold tabular-nums transition-all ${cls} ${
                    isCurr ? 'ring-2 ring-navy-900 ring-offset-1' : ''
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => {
              setSubmitError(null);
              setShowSubmitModal(true);
            }}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
          >
            Submit Examination
          </button>

          <button
            onClick={() => navigate('/dashboard')}
            className="w-full py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-medium"
          >
            Exit to Dashboard (Progress Saved)
          </button>
        </aside>

        {/* Mobile Bottom Exit/Submit Quick Actions */}
        <div className="lg:hidden flex flex-col gap-2">
          <button
            onClick={() => {
              setSubmitError(null);
              setShowSubmitModal(true);
            }}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
          >
            Submit Examination ({answeredCount}/{exam.total_questions} Answered)
          </button>
          <button
            onClick={() => navigate('/dashboard')}
            className="w-full py-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-medium"
          >
            Exit to Dashboard (Progress Saved)
          </button>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-8 shadow-2xl space-y-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-7 h-7 text-amber-500 shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-navy-900">Submit Examination?</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Once submitted, you cannot change your answers.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 p-3 rounded-xl">
              <div>
                <div className="text-lg font-bold text-emerald-700 tabular-nums">{answeredCount}</div>
                <div className="text-[11px] text-slate-600">Answered</div>
              </div>
              <div>
                <div className="text-lg font-bold text-red-700 tabular-nums">
                  {exam.total_questions - answeredCount}
                </div>
                <div className="text-[11px] text-slate-600">Unanswered</div>
              </div>
              <div>
                <div className="text-lg font-bold text-amber-700 tabular-nums">{reviewCount}</div>
                <div className="text-[11px] text-slate-600">Marked Review</div>
              </div>
            </div>

            {submitError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {submitError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
              <button
                disabled={submitting}
                onClick={() => void handleFinalSubmit(false)}
                className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Confirm Submit
              </button>
              <button
                disabled={submitting}
                onClick={() => setShowSubmitModal(false)}
                className="px-5 py-3 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const Legend: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <div className="flex items-center gap-1.5 text-slate-600">
    <span className={`w-3 h-3 rounded ${color} shrink-0`} />
    <span className="truncate">{label}</span>
  </div>
);
