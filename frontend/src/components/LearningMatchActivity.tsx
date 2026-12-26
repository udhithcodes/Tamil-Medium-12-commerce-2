import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Lightbulb,
  Loader2,
  RefreshCw,
  Shuffle,
  Sparkles,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { CelebrationEffects } from './CelebrationEffects';
import { RichAnswerText } from './RichAnswerText';
import type {
  LearningMatchAttemptResult,
  LearningPendingBatchMatch,
  LearningSessionState,
} from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/format';

interface LearningMatchActivityProps {
  sessionId: string;
  chapterTitle: string;
  sessionVersion: number;
  totalBatches?: number;
  totalQuestions?: number;
  completedCount?: number;
  pendingMatch: LearningPendingBatchMatch;
  onAdvanceSession: (nextSession: LearningSessionState, sessionCompleted: boolean) => void;
}

export const LearningMatchActivity: React.FC<LearningMatchActivityProps> = ({
  sessionId,
  chapterTitle,
  sessionVersion,
  totalBatches,
  totalQuestions,
  completedCount,
  pendingMatch,
  onAdvanceSession,
}) => {
  const [liveMatch, setLiveMatch] = useState<LearningPendingBatchMatch>(pendingMatch);
  const [currentVersion, setCurrentVersion] = useState<number>(sessionVersion);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [selectedAnswerKey, setSelectedAnswerKey] = useState<string | null>(null);
  const [openHintQid, setOpenHintQid] = useState<string | null>(null);
  const [checking, setChecking] = useState<boolean>(false);
  const [pairFeedback, setPairFeedback] = useState<{
    type: 'correct' | 'wrong';
    message: string;
  } | null>(null);
  const [wrongFlashPair, setWrongFlashPair] = useState<{
    questionId: string;
    answerKey: string;
  } | null>(null);
  const [retryTransition, setRetryTransition] = useState<LearningMatchAttemptResult | null>(null);
  const [completedResult, setCompletedResult] = useState<LearningMatchAttemptResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLiveMatch(pendingMatch);
    setCurrentVersion(sessionVersion);
    setSelectedQuestionId(null);
    setSelectedAnswerKey(null);
    setOpenHintQid(null);
    setPairFeedback(null);
    setWrongFlashPair(null);
    setRetryTransition(null);
    setCompletedResult(null);
    setError(null);
  }, [pendingMatch.batch_number, pendingMatch.round_number, sessionId]);

  useEffect(() => {
    if (!wrongFlashPair) return;
    const timer = window.setTimeout(() => setWrongFlashPair(null), 1100);
    return () => window.clearTimeout(timer);
  }, [wrongFlashPair]);

  const answerByKey = useMemo(
    () => new Map(liveMatch.shuffled_answers.map((a) => [a.answer_key, a])),
    [liveMatch.shuffled_answers]
  );

  const matchedQids = useMemo(() => {
    const set = new Set<string>(liveMatch.matched_qids || []);
    for (const q of liveMatch.questions) {
      if (q.is_matched) set.add(q.question_id);
    }
    return set;
  }, [liveMatch.matched_qids, liveMatch.questions]);

  const matchedAnswerKeys = useMemo(() => {
    const set = new Set<string>(liveMatch.matched_answer_keys || []);
    for (const a of liveMatch.shuffled_answers) {
      if (a.is_matched) set.add(a.answer_key);
    }
    return set;
  }, [liveMatch.matched_answer_keys, liveMatch.shuffled_answers]);

  const wrongQidsSet = useMemo(() => new Set<string>(liveMatch.wrong_qids || []), [liveMatch.wrong_qids]);

  const selectedQuestion = useMemo(
    () => liveMatch.questions.find((q) => q.question_id === selectedQuestionId) || null,
    [liveMatch.questions, selectedQuestionId]
  );

  const selectedAnswer = useMemo(
    () => (selectedAnswerKey ? answerByKey.get(selectedAnswerKey) || null : null),
    [answerByKey, selectedAnswerKey]
  );

  const attemptPairMatch = async (questionId: string, answerKey: string) => {
    if (checking || retryTransition || completedResult) return;
    setChecking(true);
    setError(null);
    setWrongFlashPair(null);

    try {
      const res = await apiRequest<LearningMatchAttemptResult>('/api/learning/match/attempt', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          batch_number: liveMatch.batch_number,
          question_id: questionId,
          answer_key: answerKey,
          expected_version: currentVersion,
        }),
      });

      setCurrentVersion(res.session.version);
      setSelectedQuestionId(null);
      setSelectedAnswerKey(null);

      if (res.is_correct) {
        if (openHintQid === questionId) {
          setOpenHintQid(null);
        }
        if (res.retry_round_started) {
          setPairFeedback(null);
          setRetryTransition(res);
        } else if (res.batch_unlocked_next || res.session_completed) {
          setPairFeedback(null);
          setCompletedResult(res);
        } else if (res.session.pending_batch_match) {
          setLiveMatch(res.session.pending_batch_match);
          const ansObj = answerByKey.get(answerKey);
          const qObj = liveMatch.questions.find((q) => q.question_id === questionId);
          setPairFeedback({
            type: 'correct',
            message: `Correct Match! Q${qObj?.order_in_batch ?? ''} & Answer ${ansObj?.label ?? ''} struck out.`,
          });
        }
      } else {
        if (res.session.pending_batch_match) {
          setLiveMatch(res.session.pending_batch_match);
        }
        setWrongFlashPair({ questionId, answerKey });
        setPairFeedback({
          type: 'wrong',
          message: `Incorrect Match (Attempt #${res.wrong_attempts_count}) — not struck out. This question will repeat after all ${liveMatch.total_pairs} matches finish.`,
        });
      }
    } catch (err) {
      setError((err as Error).message);
      setSelectedQuestionId(null);
      setSelectedAnswerKey(null);
    } finally {
      setChecking(false);
    }
  };

  const handleQuestionTap = (questionId: string) => {
    if (checking || matchedQids.has(questionId) || retryTransition || completedResult) return;
    setError(null);
    if (selectedAnswerKey && !matchedAnswerKeys.has(selectedAnswerKey)) {
      void attemptPairMatch(questionId, selectedAnswerKey);
      return;
    }
    setSelectedQuestionId((prev) => (prev === questionId ? null : questionId));
  };

  const handleAnswerTap = (answerKey: string) => {
    if (checking || matchedAnswerKeys.has(answerKey) || retryTransition || completedResult) return;
    setError(null);
    if (selectedQuestionId && !matchedQids.has(selectedQuestionId)) {
      void attemptPairMatch(selectedQuestionId, answerKey);
      return;
    }
    setSelectedAnswerKey((prev) => (prev === answerKey ? null : answerKey));
  };

  const handleStartRetryRound = () => {
    if (!retryTransition) return;
    const nextPending = retryTransition.session.pending_batch_match;
    setCurrentVersion(retryTransition.session.version);
    setRetryTransition(null);
    setPairFeedback(null);
    setWrongFlashPair(null);
    setSelectedQuestionId(null);
    setSelectedAnswerKey(null);
    setOpenHintQid(null);
    if (nextPending) {
      setLiveMatch(nextPending);
    }
  };

  const matchedCount = matchedQids.size;
  const totalPairs = liveMatch.total_pairs || liveMatch.questions.length;
  const roundNumber = liveMatch.round_number || 1;
  const wrongAttemptsCount = liveMatch.wrong_attempts_count ?? 0;

  // Retry Round Transition View (shown after all 5 matches finish if any had incorrect attempts)
  if (retryTransition) {
    return (
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="card-editorial p-5 sm:p-8 border-2 border-red-300 space-y-5">
          <div className="flex items-start gap-3">
            <RefreshCw className="w-7 h-7 text-red-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-espresso-secondary">{chapterTitle}</div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-espresso mt-0.5">
                Batch {liveMatch.batch_number} • Match Round {retryTransition.completed_round_number} Done
              </h1>
              <p className="text-xs sm:text-sm text-espresso-secondary mt-1">
                All {totalPairs} pairs were matched, but{' '}
                <strong className="text-red-700">
                  {retryTransition.retry_question_count} question(s)
                </strong>{' '}
                had incorrect match attempts (total incorrect attempts:{' '}
                <strong>{retryTransition.wrong_attempts_count}</strong>). Repeat only the missed
                match(es) with freshly shuffled answers until matched cleanly with zero errors!
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-ivory border border-sand-border text-center">
              <div className="font-display text-2xl font-bold text-red-700 tabular-nums">
                {retryTransition.retry_question_count}
              </div>
              <div className="text-xs text-espresso-secondary mt-0.5">Questions to Repeat</div>
            </div>
            <div className="p-3.5 rounded-xl bg-ivory border border-sand-border text-center">
              <div className="font-display text-2xl font-bold text-espresso tabular-nums">
                {retryTransition.wrong_attempts_count}
              </div>
              <div className="text-xs text-espresso-secondary mt-0.5">Total Incorrect Attempts</div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartRetryRound}
            className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold btn-primary"
          >
            <RefreshCw className="w-4 h-4" />
            Repeat {retryTransition.retry_question_count} Missed Match
            {retryTransition.retry_question_count === 1 ? '' : 'es'} (Round{' '}
            {retryTransition.completed_round_number + 1})
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // Completed Batch Match View (all matched with 0 errors in round)
  if (completedResult) {
    return (
      <div className="max-w-4xl mx-auto space-y-5">
        <CelebrationEffects
          triggerKey={`match-${sessionId}-${liveMatch.batch_number}`}
          intensity={completedResult.session_completed ? 'high' : 'medium'}
        />
        <div className="card-editorial border-2 border-emerald-400 bg-emerald-50 p-5 sm:p-8 space-y-5 animate-celebration-pop">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
            வாழ்த்துக்கள்! Batch {liveMatch.batch_number} Matched 100%!
          </div>
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-xl font-bold text-emerald-950">
                Batch {liveMatch.batch_number} Matching Complete!
              </h2>
              <p className="text-sm text-emerald-900 mt-1">
                {completedResult.session_completed
                  ? 'Every question in this batch matched cleanly with zero incorrect attempts — your session is complete!'
                  : `All matches passed cleanly! Batch ${liveMatch.batch_number + 1} is now unlocked.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onAdvanceSession(completedResult.session, completedResult.session_completed)
            }
            className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold btn-primary"
          >
            {completedResult.session_completed ? (
              <>
                View Final Results <ArrowRight className="w-4 h-4" />
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4" />
                Proceed to Batch {liveMatch.batch_number + 1}
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4 sm:space-y-5">
      {/* Header Banner */}
      <div className="card-editorial p-4 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-espresso text-ivory text-xs font-bold">
                <Shuffle className="w-3.5 h-3.5 text-champagne" />
                Batch {liveMatch.batch_number}
                {totalBatches && totalBatches > 0 ? ` of ${totalBatches}` : ''} • Match Round{' '}
                {roundNumber}
              </span>
              {totalQuestions && totalQuestions > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-ivory border border-sand-border text-espresso text-xs font-semibold tabular-nums">
                  Overall: {completedCount ?? 0} / {totalQuestions}
                </span>
              )}
              {roundNumber > 1 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-100 text-red-800 text-xs font-bold">
                  <RefreshCw className="w-3 h-3" /> Repeating Missed Pairs
                </span>
              )}
            </div>
            <h1 className="font-display text-lg sm:text-2xl font-bold text-espresso mt-2">
              Match the Correct Answer
            </h1>
            <p className="text-xs sm:text-sm text-espresso-secondary mt-0.5">
              Select any Question and its matching Shuffled Answer. Correct pairs strike out
              immediately; wrong pairs stay active, count as an incorrect attempt, and repeat after
              all {totalPairs} matches finish.
            </p>
          </div>

          <div className="flex sm:flex-col gap-2 shrink-0">
            <div className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-ivory border border-sand-border text-center">
              <div className="text-[11px] text-espresso-secondary">Struck Out</div>
              <div className="font-display text-base sm:text-lg font-bold text-emerald-700 tabular-nums">
                {matchedCount} / {totalPairs}
              </div>
            </div>
            <div className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-ivory border border-sand-border text-center">
              <div className="text-[11px] text-espresso-secondary">Incorrect</div>
              <div
                className={`font-display text-base sm:text-lg font-bold tabular-nums ${wrongAttemptsCount > 0 ? 'text-red-700' : 'text-espresso'
                  }`}
              >
                {wrongAttemptsCount}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Live Selection & Feedback Bar (Crucial for Mobile Scrolling) */}
      <div className="sticky top-[3.75rem] z-10">
        {checking ? (
          <div className="rounded-2xl border-2 border-espresso bg-espresso text-ivory px-4 py-3 shadow-editorial-lg flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            <Loader2 className="w-4 h-4 animate-spin text-champagne shrink-0" />
            <span>Checking your match...</span>
          </div>
        ) : selectedQuestion ? (
          <div className="rounded-2xl border-2 border-espresso bg-espresso text-ivory px-4 py-3 shadow-editorial-lg flex items-center justify-between gap-3">
            <div className="min-w-0 text-xs sm:text-sm">
              <span className="font-bold text-champagne mr-1.5">
                Selected Q{selectedQuestion.order_in_batch}:
              </span>
              <span className="truncate inline-block max-w-full align-bottom">
                {selectedQuestion.question_text}
              </span>
              <div className="text-[11px] text-[#E7DCCB] mt-0.5">
                Now tap the matching Shuffled Answer
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedQuestionId(null)}
              className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold shrink-0"
            >
              Cancel
            </button>
          </div>
        ) : selectedAnswer ? (
          <div className="rounded-2xl border-2 border-espresso bg-espresso text-ivory px-4 py-3 shadow-editorial-lg flex items-center justify-between gap-3">
            <div className="min-w-0 text-xs sm:text-sm">
              <span className="font-bold text-champagne mr-1.5">
                Selected Answer {selectedAnswer.label}
              </span>
              <div className="text-[11px] text-[#E7DCCB] mt-0.5">
                Now tap the matching Question
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAnswerKey(null)}
              className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold shrink-0"
            >
              Cancel
            </button>
          </div>
        ) : pairFeedback ? (
          <div
            className={`rounded-2xl border-2 px-4 py-3 shadow-editorial flex items-start gap-2.5 text-xs sm:text-sm font-semibold ${pairFeedback.type === 'correct'
              ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
              : 'border-red-400 bg-red-50 text-red-950'
              }`}
          >
            {pairFeedback.type === 'correct' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{pairFeedback.message}</span>
          </div>
        ) : (
          <div className="rounded-2xl border border-sand-border bg-ivory/95 px-4 py-2.5 text-xs sm:text-sm text-espresso-secondary flex items-center gap-2 shadow-editorial">
            <AlertCircle className="w-4 h-4 text-champagne shrink-0" />
            <span>Tap any Question, then tap its matching Answer (or tap Answer first).</span>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Responsive Grid: Stacked cleanly on Mobile (< lg), Two Columns side-by-side on Desktop (lg+) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6 items-start">
        {/* Questions List */}
        <div className="card-editorial p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-sand-border">
            <h2 className="font-display text-sm sm:text-base font-bold text-espresso">
              Questions ({totalPairs - matchedCount} remaining)
            </h2>
            <span className="text-[11px] text-espresso-secondary">Tap any question</span>
          </div>

          <div className="space-y-2.5">
            {liveMatch.questions.map((q) => {
              const isMatched = matchedQids.has(q.question_id);
              const isSelected = selectedQuestionId === q.question_id;
              const isFlashingWrong = wrongFlashPair?.questionId === q.question_id;
              const hadWrongEarlier = wrongQidsSet.has(q.question_id);
              const isHintOpen = !isMatched && openHintQid === q.question_id;
              const matchedAns = q.matched_answer_key
                ? answerByKey.get(q.matched_answer_key)
                : undefined;

              return (
                <div
                  key={q.question_id}
                  role="button"
                  tabIndex={isMatched || checking ? -1 : 0}
                  aria-disabled={isMatched || checking}
                  onClick={() => {
                    if (!isMatched && !checking) handleQuestionTap(q.question_id);
                  }}
                  onKeyDown={(e) => {
                    if (!isMatched && !checking && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      handleQuestionTap(q.question_id);
                    }
                  }}
                  className={`w-full min-h-[52px] text-left p-3.5 sm:p-4 rounded-2xl border-2 transition-all space-y-2.5 ${isMatched
                    ? 'border-emerald-300 bg-emerald-50/75 opacity-65 cursor-default'
                    : isFlashingWrong
                      ? 'border-red-500 bg-red-50 ring-2 ring-red-200 cursor-pointer'
                      : isSelected
                        ? 'border-espresso bg-sand-selected ring-2 ring-champagne/60 shadow-sm cursor-pointer'
                        : 'border-sand-border bg-ivory hover:border-champagne active:bg-sand-selected cursor-pointer'
                    }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-lg font-bold ${isMatched
                          ? 'bg-emerald-600 text-white'
                          : isSelected
                            ? 'bg-espresso text-ivory'
                            : 'bg-sand-selected text-espresso'
                          }`}
                      >
                        Q{q.order_in_batch}
                      </span>
                      <span className="text-[11px] text-espresso-secondary font-medium">
                        Ch {q.chapter_number} • Q{q.question_number} •{' '}
                        {QUESTION_TYPE_LABELS[q.question_type]?.marks ?? q.marks}M
                      </span>
                    </div>

                    {isMatched ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                        <Check className="w-3 h-3" />
                        Struck Out{matchedAns ? ` (${matchedAns.label})` : ''}
                      </span>
                    ) : isFlashingWrong ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-bold">
                        <X className="w-3 h-3" /> Wrong Attempt
                      </span>
                    ) : hadWrongEarlier ? (
                      <span className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
                        Will repeat
                      </span>
                    ) : null}
                  </div>

                  <p
                    className={`text-sm sm:text-base font-bold leading-relaxed break-words ${isMatched
                      ? 'line-through decoration-2 decoration-emerald-700 text-emerald-950/75'
                      : 'text-espresso'
                      }`}
                  >
                    {q.question_text}
                  </p>

                  {!isMatched && q.hint && (
                    <div
                      className="pt-0.5 space-y-2"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setOpenHintQid((prev) => (prev === q.question_id ? null : q.question_id))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${isHintOpen
                          ? 'bg-amber-100 border-amber-400 text-amber-950'
                          : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                          }`}
                      >
                        <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        {isHintOpen ? 'Hide Hint' : 'Show Hint'}
                      </button>

                      {isHintOpen && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1.5">
                          <p className="text-xs text-amber-950 font-semibold break-words">
                            {q.hint.summary}
                          </p>
                          {q.hint.clues.length > 0 && (
                            <ul className="space-y-1 text-xs text-amber-900 list-disc pl-4">
                              {q.hint.clues.map((clue, ci) => (
                                <li key={ci} className="break-words">
                                  {clue}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Shuffled Answers List */}
        <div className="card-editorial p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-sand-border">
            <h2 className="font-display text-sm sm:text-base font-bold text-espresso">
              Shuffled Answers
            </h2>
            <span className="text-[11px] text-espresso-secondary">
              {selectedQuestion
                ? `Tap answer for Q${selectedQuestion.order_in_batch}`
                : 'Tap any answer'}
            </span>
          </div>

          <div className="space-y-2.5">
            {liveMatch.shuffled_answers.map((ans) => {
              const isMatched = matchedAnswerKeys.has(ans.answer_key);
              const isSelected = selectedAnswerKey === ans.answer_key;
              const isFlashingWrong = wrongFlashPair?.answerKey === ans.answer_key;

              return (
                <button
                  key={ans.answer_key}
                  type="button"
                  disabled={isMatched || checking}
                  onClick={() => handleAnswerTap(ans.answer_key)}
                  className={`w-full min-h-[56px] text-left p-3.5 sm:p-4 rounded-2xl border-2 transition-all space-y-2 ${isMatched
                    ? 'border-emerald-300 bg-emerald-50/75 opacity-65 cursor-default'
                    : isFlashingWrong
                      ? 'border-red-500 bg-red-50 ring-2 ring-red-200'
                      : isSelected
                        ? 'border-espresso bg-sand-selected ring-2 ring-champagne/60 shadow-sm'
                        : 'border-sand-border bg-ivory hover:border-champagne active:bg-sand-selected'
                    }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${isMatched
                        ? 'bg-emerald-600 text-white'
                        : isSelected
                          ? 'bg-espresso text-ivory'
                          : 'bg-sand-selected text-espresso'
                        }`}
                    >
                      Answer {ans.label}
                    </span>

                    {isMatched ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                        <Check className="w-3 h-3" /> Struck Out
                      </span>
                    ) : isFlashingWrong ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-bold">
                        <X className="w-3 h-3" /> Wrong Attempt
                      </span>
                    ) : isSelected ? (
                      <span className="text-[11px] font-bold text-espresso">Selected</span>
                    ) : (
                      <span className="text-[11px] font-medium text-espresso-secondary">
                        Tap to match
                      </span>
                    )}
                  </div>

                  <div
                    className={`min-w-0 break-words ${isMatched
                      ? 'line-through [&_*]:line-through [&_*]:decoration-2 [&_*]:decoration-emerald-700 text-emerald-950/75'
                      : ''
                      }`}
                  >
                    <RichAnswerText text={ans.answer_text} className="text-sm break-words" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
