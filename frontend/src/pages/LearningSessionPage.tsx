import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lightbulb,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Unlock,
  X,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { CelebrationEffects } from '../components/CelebrationEffects';
import { LearningMatchActivity } from '../components/LearningMatchActivity';
import { RichAnswerText } from '../components/RichAnswerText';
import type {
  Interactive2MChipOption,
  LearningAnswerFeedback,
  LearningBatchSummary,
  LearningRoundSummary,
  LearningSessionState,
} from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/format';

const READING_CHECKBOX_LABELS = [
  'Read 1st time',
  'Read 2nd time',
  'Read 3rd time',
] as const;

export const LearningSessionPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();

  const [session, setSession] = useState<LearningSessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedOption, setSelectedOption] = useState<string>('');
  const [descriptiveInput, setDescriptiveInput] = useState<string>('');
  const [pointChecks, setPointChecks] = useState<Record<number, 'yes' | 'no'>>({});
  const [pointChecklistShown, setPointChecklistShown] = useState<boolean>(false);
  const [placedChips, setPlacedChips] = useState<Record<number, Interactive2MChipOption | null>>({});
  const [selectedChip, setSelectedChip] = useState<Interactive2MChipOption | null>(null);
  const [activeBlankIdx, setActiveBlankIdx] = useState<number | null>(null);
  const [readingChecks, setReadingChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [readingDone, setReadingDone] = useState<boolean>(false);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [revealedAnswer, setRevealedAnswer] = useState<boolean>(false);
  const [revealedAnswerText, setRevealedAnswerText] = useState<string | null>(null);
  const [loadingReveal, setLoadingReveal] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<LearningAnswerFeedback | null>(null);
  const [activeBatchSummary, setActiveBatchSummary] = useState<LearningBatchSummary | null>(null);
  const [activeRoundSummary, setActiveRoundSummary] = useState<LearningRoundSummary | null>(null);
  const [pendingNextSession, setPendingNextSession] = useState<LearningSessionState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftKey = `tn_learning_draft_${sessionId}`;

  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    setSession(null);
    setActiveBatchSummary(null);
    setActiveRoundSummary(null);
    setPendingNextSession(null);
    setFeedback(null);
    setSelectedOption('');
    setDescriptiveInput('');
    setPointChecks({});
    setPointChecklistShown(false);
    setPlacedChips({});
    setSelectedChip(null);
    setActiveBlankIdx(null);
    setReadingChecks([false, false, false]);
    setReadingDone(false);
    setShowHint(false);
    setRevealedAnswer(false);
    setRevealedAnswerText(null);
    setError(null);
    apiRequest<LearningSessionState>(`/api/learning/resume?session_id=${sessionId}`)
      .then((s) => {
        if (s.session_status === 'completed') {
          navigate(`/learning/results/${s.id}`, { replace: true });
          return;
        }
        setSession(s);
        if (s.pending_round_summary) {
          setActiveRoundSummary(s.pending_round_summary);
        }
        try {
          const raw = localStorage.getItem(draftKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            const attemptMatches =
              parsed.attempt_count === undefined || parsed.attempt_count === s.total_attempts;
            if (parsed.question_id === s.current_question_id && attemptMatches) {
              setSelectedOption(parsed.selectedOption || '');
              setDescriptiveInput(parsed.descriptiveInput || '');
              setPointChecks(parsed.pointChecks || {});
              setPointChecklistShown(Boolean(parsed.pointChecklistShown));
              const validSpec = s.current_question?.interactive_2m;
              if (validSpec && parsed.placedChips && typeof parsed.placedChips === 'object') {
                const optionMap = new Map(validSpec.options.map((opt) => [opt.id, opt.text]));
                const sanitized: Record<number, Interactive2MChipOption | null> = {};
                for (const [k, chip] of Object.entries(parsed.placedChips)) {
                  const idxNum = Number(k);
                  const c = chip as Interactive2MChipOption | null;
                  if (
                    Number.isInteger(idxNum) &&
                    idxNum >= 0 &&
                    idxNum < validSpec.blank_count &&
                    c &&
                    optionMap.get(c.id) === c.text
                  ) {
                    sanitized[idxNum] = c;
                  }
                }
                setPlacedChips(sanitized);
              } else {
                setPlacedChips({});
              }
              if (Array.isArray(parsed.readingChecks) && parsed.readingChecks.length === 3) {
                setReadingChecks([
                  Boolean(parsed.readingChecks[0]),
                  Boolean(parsed.readingChecks[1]),
                  Boolean(parsed.readingChecks[2]),
                ]);
              }
              setReadingDone(Boolean(parsed.readingDone));
            }
          }
        } catch {
          // ignore
        }
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [sessionId, navigate, draftKey]);

  const currentQ = session?.current_question || null;

  useEffect(() => {
    if (!currentQ) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          question_id: currentQ.id,
          attempt_count: session?.total_attempts ?? 0,
          selectedOption,
          descriptiveInput,
          pointChecks,
          pointChecklistShown,
          placedChips,
          readingChecks,
          readingDone,
        })
      );
    } catch {
      // ignore
    }
  }, [
    currentQ,
    selectedOption,
    descriptiveInput,
    pointChecks,
    pointChecklistShown,
    placedChips,
    readingChecks,
    readingDone,
    session?.total_attempts,
    draftKey,
  ]);

  const submitAnswer = async (selfAssessedCorrect?: boolean) => {
    if (!session || !currentQ) return;
    const isMcq = currentQ.question_type === 'mcq';
    const interactiveSpec = currentQ.interactive_2m || null;
    const isInteractive2M = Boolean(interactiveSpec && interactiveSpec.blank_count > 0);
    const isPointCheck =
      !isInteractive2M &&
      (currentQ.question_type === 'very_short' || currentQ.question_type === 'short') &&
      (currentQ.answer_points?.length || 0) > 0;

    if (isMcq && !selectedOption) {
      setError('Please select an answer option.');
      return;
    }

    let interactiveAnswers: string[] | undefined;
    if (isInteractive2M && interactiveSpec) {
      const placedArr: string[] = [];
      for (let i = 0; i < interactiveSpec.blank_count; i++) {
        const chip = placedChips[i];
        if (!chip || !chip.text.trim()) {
          setError(`Please place an answer into Blank #${i + 1}.`);
          return;
        }
        placedArr.push(chip.text);
      }
      interactiveAnswers = placedArr;
    }

    let formattedPointChecks: Array<{ point_index: number; point_text: string; status: 'yes' | 'no' }> | undefined;
    if (isPointCheck && currentQ.answer_points) {
      const missing = currentQ.answer_points.findIndex((_, idx) => !pointChecks[idx]);
      if (missing !== -1) {
        setError(`Please tick Yes or No for Point ${missing + 1}.`);
        return;
      }
      formattedPointChecks = currentQ.answer_points.map((pt, idx) => ({
        point_index: idx,
        point_text: pt,
        status: pointChecks[idx],
      }));
    }

    const answerVal = isMcq
      ? selectedOption
      : isPointCheck || isInteractive2M
        ? ''
        : descriptiveInput || '(Self-reviewed with source answer)';

    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<LearningAnswerFeedback>('/api/learning/answer', {
        method: 'POST',
        body: JSON.stringify({
          session_id: session.id,
          question_id: currentQ.id,
          selected_answer: answerVal,
          self_assessed_correct: isPointCheck || isInteractive2M ? undefined : selfAssessedCorrect,
          point_checks: formattedPointChecks,
          interactive_answers: interactiveAnswers,
          expected_version: session.version,
        }),
      });
      if (isPointCheck) {
        advanceAfterFeedback(res);
      } else {
        setFeedback(res);
      }
      localStorage.removeItem(draftKey);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const resetQuestionInputs = () => {
    setFeedback(null);
    setSelectedOption('');
    setDescriptiveInput('');
    setPointChecks({});
    setPointChecklistShown(false);
    setPlacedChips({});
    setSelectedChip(null);
    setActiveBlankIdx(null);
    setReadingChecks([false, false, false]);
    setReadingDone(false);
    setShowHint(false);
    setRevealedAnswer(false);
    setRevealedAnswerText(null);
    setError(null);
  };

  const advanceAfterFeedback = (fb: LearningAnswerFeedback) => {
    if (fb.round_summary) {
      setActiveRoundSummary(fb.round_summary);
      setPendingNextSession(fb.session);
      resetQuestionInputs();
      return;
    }
    if (fb.batch_summary) {
      setActiveBatchSummary(fb.batch_summary);
      setPendingNextSession(fb.session);
      resetQuestionInputs();
      return;
    }
    if (fb.session_completed) {
      navigate(`/learning/results/${fb.session.id}`);
      return;
    }
    setSession(fb.session);
    resetQuestionInputs();
  };

  const handleNextQuestion = () => {
    if (!feedback) return;
    advanceAfterFeedback(feedback);
  };

  const handleContinueFromRoundSummary = async () => {
    const nextSess = pendingNextSession || session;
    if (!nextSess) return;
    if (activeRoundSummary?.session_completed || nextSess.session_status === 'completed') {
      navigate(`/learning/results/${nextSess.id}`);
      return;
    }
    try {
      const acked = await apiRequest<LearningSessionState>(
        `/api/learning/sessions/${nextSess.id}/continue-round`,
        { method: 'POST' }
      );
      setSession(acked);
    } catch {
      setSession({ ...nextSess, pending_round_summary: null });
    }
    setPendingNextSession(null);
    setActiveRoundSummary(null);
    resetQuestionInputs();
  };

  const handleContinueFromBatchSummary = () => {
    const nextSess = pendingNextSession || session;
    if (!nextSess) return;
    if (activeBatchSummary?.session_completed || nextSess.session_status === 'completed') {
      navigate(`/learning/results/${nextSess.id}`);
      return;
    }
    setSession(nextSess);
    setPendingNextSession(null);
    setActiveBatchSummary(null);
    resetQuestionInputs();
  };

  const toggleRevealSourceAnswer = async () => {
    if (!session || !currentQ) return;
    if (revealedAnswer) {
      setRevealedAnswer(false);
      return;
    }
    if (revealedAnswerText !== null) {
      setRevealedAnswer(true);
      return;
    }
    setLoadingReveal(true);
    setError(null);
    try {
      const rev = await apiRequest<{ answer_text: string | null }>(
        `/api/learning/reveal/${session.id}/${currentQ.id}`
      );
      setRevealedAnswerText(rev.answer_text);
      setRevealedAnswer(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingReveal(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-espresso gap-3">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Resuming from where you stopped...</span>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-700 p-6 rounded-2xl max-w-2xl mx-auto">
        <p className="font-semibold mb-2">Error</p>
        <p className="text-sm mb-4">{error}</p>
        <Link to="/learning/setup" className="text-sm underline font-semibold">
          Return to Learning Exam Setup
        </Link>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  // Dedicated MCQ Round-by-Round Summary View (repeat only incorrect questions until 100%)
  if (activeRoundSummary) {
    return (
      <div className="max-w-4xl mx-auto space-y-5">
        {activeRoundSummary.wrong_in_round === 0 && (
          <CelebrationEffects
            triggerKey={`round-${session.id}-${activeRoundSummary.round_number}`}
            intensity="high"
          />
        )}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 shadow-sm space-y-6 animate-celebration-pop">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              {activeRoundSummary.wrong_in_round === 0 && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold mb-2">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                  வாழ்த்துக்கள்! Round Passed 100%!
                </div>
              )}
              <div className="text-xs font-semibold text-espresso-secondary">{session.chapter_title}</div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-espresso mt-0.5">
                Round {activeRoundSummary.round_number} Complete ({activeRoundSummary.total_in_round} Questions)
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {activeRoundSummary.wrong_in_round > 0
                  ? `Only the ${activeRoundSummary.wrong_in_round} incorrectly answered questions below will be repeated in Round ${activeRoundSummary.next_round_number}. Keep going until you reach 100% accuracy!`
                  : `Amazing! You answered all questions correctly and achieved 100% mastery across all ${activeRoundSummary.overall_total} MCQs!`}
              </p>
            </div>
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${activeRoundSummary.wrong_in_round > 0
                ? 'bg-red-100 text-red-800'
                : 'bg-emerald-100 text-emerald-800'
                }`}
            >
              {activeRoundSummary.wrong_in_round > 0
                ? `${activeRoundSummary.wrong_in_round} Incorrect to Repeat`
                : '100% Accuracy Achieved!'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center">
              <div className="text-2xl font-bold text-espresso tabular-nums">
                {activeRoundSummary.total_in_round}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">Asked in Round {activeRoundSummary.round_number}</div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-center">
              <div className="text-2xl font-bold text-emerald-700 tabular-nums">
                {activeRoundSummary.correct_in_round}
              </div>
              <div className="text-xs font-semibold text-emerald-900 mt-0.5">Correct in Round</div>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-center">
              <div className="text-2xl font-bold text-red-700 tabular-nums">
                {activeRoundSummary.wrong_in_round}
              </div>
              <div className="text-xs font-semibold text-red-900 mt-0.5">Incorrect (Repeat Next)</div>
            </div>
            <div className="rounded-xl border border-champagne bg-sand-selected p-3.5 text-center">
              <div className="text-2xl font-bold text-espresso tabular-nums">
                {activeRoundSummary.overall_completed}/{activeRoundSummary.overall_total}
              </div>
              <div className="text-xs text-espresso-secondary mt-0.5">Mastered ({activeRoundSummary.accuracy_percent}%)</div>
            </div>
          </div>

          {activeRoundSummary.wrong_questions.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-espresso">
                Incorrect Questions Selected for Round {activeRoundSummary.next_round_number} ({activeRoundSummary.wrong_questions.length})
              </h2>
              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {activeRoundSummary.wrong_questions.map((wq, idx) => (
                  <div
                    key={wq.question_id}
                    className="rounded-xl border border-red-200 bg-red-50/40 px-3.5 py-2.5 flex items-start gap-2.5"
                  >
                    <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-bold shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 text-xs sm:text-sm text-espresso">
                      <span className="font-semibold text-espresso-secondary mr-1.5">
                        Ch {wq.chapter_number} • Q{wq.question_number}:
                      </span>
                      <span className="break-words">{wq.question_text}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            onClick={() => void handleContinueFromRoundSummary()}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-white text-sm font-bold ${activeRoundSummary.wrong_in_round > 0
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
          >
            {activeRoundSummary.session_completed ? (
              <>
                View Final 100% Results <ArrowRight className="w-4 h-4" />
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" />
                Start Round {activeRoundSummary.next_round_number} — Repeat {activeRoundSummary.next_round_count} Incorrect Questions
              </>
            )}
          </button>
        </div>

        <div className="text-center">
          <Link to="/dashboard" className="text-xs text-espresso-secondary hover:text-espresso underline">
            Return to Dashboard (progress is saved automatically)
          </Link>
        </div>
      </div>
    );
  }

  // Dedicated 5-Question Batch Summary View (shows how many Yes vs No before retrying missed questions)
  if (activeBatchSummary) {
    return (
      <div className="max-w-4xl mx-auto space-y-5">
        {!activeBatchSummary.has_retry_questions && (
          <CelebrationEffects
            triggerKey={`batch-${session.id}-${activeBatchSummary.batch_number}`}
            intensity={activeBatchSummary.session_completed ? 'high' : 'medium'}
          />
        )}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 shadow-sm space-y-6 animate-celebration-pop">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              {!activeBatchSummary.has_retry_questions && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold mb-2">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                  வாழ்த்துக்கள்! Batch {activeBatchSummary.batch_number} Passed 100%!
                </div>
              )}
              <div className="text-xs font-semibold text-espresso-secondary">{session.chapter_title}</div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-espresso mt-0.5">
                Batch {activeBatchSummary.batch_number} Summary ({activeBatchSummary.total_questions} Questions)
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {activeBatchSummary.has_retry_questions
                  ? 'Ask your friend to re-read the missed questions below and answer them again correctly.'
                  : activeBatchSummary.session_completed
                    ? 'All questions in this practice session are completed!'
                    : `All ${activeBatchSummary.total_questions} questions passed! Batch ${activeBatchSummary.batch_number + 1} is now unlocked.`}
              </p>
            </div>
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${activeBatchSummary.has_retry_questions
                ? 'bg-red-100 text-red-800'
                : 'bg-emerald-100 text-emerald-800'
                }`}
            >
              {activeBatchSummary.has_retry_questions
                ? `${activeBatchSummary.retry_count} Question(s) Need Re-Test`
                : 'Batch Passed 100%'}
            </span>
          </div>

          {/* Question & Point Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-center">
              <div className="text-2xl font-bold text-emerald-700 tabular-nums">
                {activeBatchSummary.correct_questions_count}
              </div>
              <div className="text-xs font-semibold text-emerald-900 mt-0.5">
                Correct (All Yes)
              </div>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-center">
              <div className="text-2xl font-bold text-red-700 tabular-nums">
                {activeBatchSummary.incorrect_questions_count}
              </div>
              <div className="text-xs font-semibold text-red-900 mt-0.5">
                Missed (Had No)
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-white p-3.5 text-center">
              <div className="text-2xl font-bold text-emerald-700 tabular-nums">
                {activeBatchSummary.total_yes_points}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">Total Yes Ticks</div>
            </div>
            <div className="rounded-xl border border-red-200 bg-white p-3.5 text-center">
              <div className="text-2xl font-bold text-red-700 tabular-nums">
                {activeBatchSummary.total_no_points}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">Total No Ticks</div>
            </div>
          </div>

          {/* Per-Question Breakdown in Batch */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-espresso">Question-by-Question Check</h2>
            {activeBatchSummary.items.map((item) => (
              <div
                key={item.question_id}
                className={`rounded-xl border-2 p-4 space-y-2.5 ${item.is_correct
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-red-200 bg-red-50/50'
                  }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="px-2 py-0.5 rounded-md bg-espresso text-ivory text-xs font-bold shrink-0">
                      Q{item.order_in_batch}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900 break-words">
                        {item.question_text}
                      </p>
                      <span className="text-[11px] text-slate-500">
                        {QUESTION_TYPE_LABELS[item.question_type].ta} • {item.marks}{' '}
                        {item.marks === 1 ? 'Mark' : 'Marks'}
                        {item.attempt_number > 1 ? ` • Attempt #${item.attempt_number}` : ''}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${item.is_correct
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-red-100 text-red-800'
                      }`}
                  >
                    {item.is_correct ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5" />
                    )}
                    {item.is_point_check
                      ? `${item.yes_count} Yes / ${item.no_count} No`
                      : item.is_correct
                        ? 'Correct'
                        : 'Needs Retry'}
                  </span>
                </div>

                {item.points && item.points.length > 0 && (
                  <div className="grid sm:grid-cols-2 gap-1.5 pt-1">
                    {item.points.map((pt) => (
                      <div
                        key={pt.point_index}
                        className={`text-xs px-2.5 py-1.5 rounded-lg border flex items-start gap-2 ${pt.status === 'yes'
                          ? 'bg-white border-emerald-200 text-emerald-950'
                          : 'bg-red-100/70 border-red-300 text-red-950 font-medium'
                          }`}
                      >
                        {pt.status === 'yes' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <X className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <span className="whitespace-pre-line break-words min-w-0">
                          {pt.point_text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <button
            onClick={handleContinueFromBatchSummary}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-ivory text-sm font-bold ${activeBatchSummary.has_retry_questions
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-espresso hover:bg-espresso-hover'
              }`}
          >
            {activeBatchSummary.session_completed ? (
              <>
                View Final Results <ArrowRight className="w-4 h-4" />
              </>
            ) : activeBatchSummary.has_retry_questions ? (
              <>
                <RefreshCw className="w-4 h-4" />
                Re-test Missed Questions ({activeBatchSummary.retry_count})
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4" />
                Start Batch {activeBatchSummary.batch_number + 1}
              </>
            )}
          </button>
        </div>

        <div className="text-center">
          <Link to="/dashboard" className="text-xs text-espresso-secondary hover:text-espresso underline">
            Return to Dashboard (progress is saved automatically)
          </Link>
        </div>
      </div>
    );
  }

  if (session.pending_batch_match && !feedback) {
    return (
      <div className="space-y-5">
        <LearningMatchActivity
          key={`${session.id}-${session.pending_batch_match.batch_number}`}
          sessionId={session.id}
          chapterTitle={session.chapter_title}
          sessionVersion={session.version}
          totalBatches={session.total_batches}
          totalQuestions={session.total_questions}
          completedCount={session.completed_count}
          pendingMatch={session.pending_batch_match}
          onAdvanceSession={(nextSess, completed) => {
            resetQuestionInputs();
            if (completed) {
              navigate(`/learning/results/${nextSess.id}`);
              return;
            }
            setSession(nextSess);
          }}
        />
        <div className="text-center">
          <Link to="/dashboard" className="text-xs text-espresso-secondary hover:text-espresso underline">
            Return to Dashboard (progress is saved automatically)
          </Link>
        </div>
      </div>
    );
  }

  if (!currentQ) {
    return null;
  }

  const isMcq = currentQ.question_type === 'mcq';
  const interactiveSpec = currentQ.interactive_2m || null;
  const isInteractive2M = Boolean(interactiveSpec && interactiveSpec.blank_count > 0);
  const isInteractiveReadingMode = session.mode === 'interactive_2m';
  const easyReadingAnswerText = isInteractiveReadingMode
    ? currentQ.easy_answer_text || ''
    : '';
  const readingAnswerText = isInteractiveReadingMode
    ? currentQ.reading_answer_text || revealedAnswerText || ''
    : '';
  const requiresReadingSession = Boolean(isInteractiveReadingMode && readingAnswerText.trim());
  const isReadingPhase = requiresReadingSession && !readingDone && !feedback;
  const readCount = readingChecks.filter(Boolean).length;
  const allThreeRead = readingChecks[0] && readingChecks[1] && readingChecks[2];
  const answerPoints = currentQ.answer_points || [];
  const isPointChecklist =
    !isInteractive2M &&
    (currentQ.question_type === 'very_short' || currentQ.question_type === 'short') &&
    answerPoints.length > 0;
  const yesTickCount = answerPoints.filter((_, idx) => pointChecks[idx] === 'yes').length;
  const noTickCount = answerPoints.filter((_, idx) => pointChecks[idx] === 'no').length;
  const remainingPointsToTick = answerPoints.length - yesTickCount - noTickCount;

  const usedChipIds = new Set(
    Object.values(placedChips)
      .filter((c): c is Interactive2MChipOption => Boolean(c))
      .map((c) => c.id)
  );
  const filledBlanksCount = interactiveSpec
    ? Array.from({ length: interactiveSpec.blank_count }).filter((_, idx) => Boolean(placedChips[idx])).length
    : 0;
  const allInteractiveBlanksFilled = interactiveSpec ? filledBlanksCount === interactiveSpec.blank_count : false;

  const handleChipClick = (chip: Interactive2MChipOption) => {
    if (feedback) return;
    if (activeBlankIdx !== null) {
      setPlacedChips((prev) => ({ ...prev, [activeBlankIdx]: chip }));
      setActiveBlankIdx(null);
      setSelectedChip(null);
      return;
    }
    setSelectedChip((prev) => (prev?.id === chip.id ? null : chip));
  };

  const handleBlankClick = (blankIdx: number) => {
    if (feedback) return;
    if (selectedChip) {
      setPlacedChips((prev) => ({ ...prev, [blankIdx]: selectedChip }));
      setSelectedChip(null);
      setActiveBlankIdx(null);
      return;
    }
    if (placedChips[blankIdx]) {
      setPlacedChips((prev) => ({ ...prev, [blankIdx]: null }));
      setActiveBlankIdx(null);
      return;
    }
    setActiveBlankIdx((prev) => (prev === blankIdx ? null : blankIdx));
  };

  const typeInfo = QUESTION_TYPE_LABELS[currentQ.question_type];
  const displaySession = feedback ? feedback.session : session;
  const isMcqRounds = displaySession.learning_flow === 'mcq_rounds';
  const finishedRound = feedback?.round_summary || null;
  const roundNum = finishedRound
    ? finishedRound.round_number
    : displaySession.round_number || displaySession.current_batch || 1;
  const roundTotal = finishedRound
    ? finishedRound.total_in_round
    : displaySession.round_total_questions || displaySession.total_questions;
  const roundIndex = finishedRound
    ? finishedRound.total_in_round
    : displaySession.round_current_index || 1;
  const roundAnswered = finishedRound
    ? finishedRound.total_in_round
    : displaySession.round_answered_count || 0;
  const roundCorrect = finishedRound
    ? finishedRound.correct_in_round
    : displaySession.round_correct_count || 0;
  const roundWrong = finishedRound
    ? finishedRound.wrong_in_round
    : displaySession.round_wrong_count || 0;
  const retryCount = displaySession.retry_queue.length;
  const hasNextBatch = displaySession.current_batch < displaySession.total_batches;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Top Batch / Round & Progress Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-espresso-secondary">{session.chapter_title}</div>
            {isMcqRounds ? (
              <div className="text-sm font-bold text-slate-900 mt-0.5 flex flex-wrap items-center gap-2">
                <span>
                  Round {roundNum} • Question {roundIndex} of {roundTotal}
                </span>
                {roundNum > 1 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-bold">
                    <RefreshCw className="w-3 h-3" /> Repeating Missed Questions
                  </span>
                )}
              </div>
            ) : (
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                Batch {displaySession.current_batch} of {displaySession.total_batches}
                {displaySession.in_retry_phase && (
                  <span className="ml-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-bold">
                    <RefreshCw className="w-3 h-3" /> Retry Queue
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">
              {isMcqRounds ? 'Mastered Overall' : 'Overall Progress'}
            </div>
            <div className="text-base font-bold text-espresso tabular-nums">
              {displaySession.completed_count} / {displaySession.total_questions} ({displaySession.progress_percent}%)
            </div>
          </div>
        </div>

        {/* Round Progress / 5-Question Batch Visual Indicator */}
        {isMcqRounds ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold tabular-nums">
                Round {roundNum} Correct: {roundCorrect}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 font-semibold tabular-nums">
                Incorrect (Will Repeat): {roundWrong}
              </span>
            </div>
            <span className="text-slate-500 font-medium tabular-nums">
              Remaining in Round {roundNum}: {Math.max(0, roundTotal - roundAnswered)}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {displaySession.batch_question_ids.map((qid, idx) => {
              const done = displaySession.batch_completed_ids.includes(qid);
              const inRetry = displaySession.retry_queue.includes(qid);
              const isCurrent = qid === currentQ.id && !feedback;
              return (
                <div
                  key={qid}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${done
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : inRetry
                      ? 'bg-red-50 border-red-400 text-red-700'
                      : isCurrent
                        ? 'bg-espresso border-espresso text-ivory'
                        : 'bg-ivory border-sand-border text-espresso-secondary'
                    }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : inRetry ? (
                    <RefreshCw className="w-3.5 h-3.5" />
                  ) : null}
                  Q{idx + 1}
                </div>
              );
            })}

            {hasNextBatch && (
              <div className="w-full sm:w-auto sm:ml-auto inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-medium">
                {feedback?.batch_unlocked_next ? (
                  <>
                    <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 font-semibold">
                      Batch {displaySession.current_batch} Unlocked!
                    </span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    Batch {displaySession.current_batch + 1} Locked
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Overall Progress Track */}
        <div className="w-full h-2 bg-sand-selected rounded-full overflow-hidden">
          <div
            className="h-full bg-champagne rounded-full transition-all duration-300"
            style={{ width: `${Math.min(100, displaySession.progress_percent)}%` }}
          />
        </div>
      </div>

      {/* Retry Queue / Round Info Banner */}
      {!isMcqRounds && retryCount > 0 && !feedback?.batch_unlocked_next && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>
            <strong>{retryCount}</strong> question(s) in the retry queue. The next batch will not unlock until all 5 questions in this batch are answered correctly.
          </span>
        </div>
      )}
      {isMcqRounds && roundNum > 1 && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>
            <strong>Round {roundNum}:</strong> Practising only the <strong>{roundTotal}</strong> incorrect question(s) from Round {roundNum - 1}. Any wrong answer now will repeat in Round {roundNum + 1}.
          </span>
        </div>
      )}

      {/* Main Question Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 shadow-sm space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-espresso text-ivory text-xs font-bold">
              Chapter {currentQ.chapter_number}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-sand-selected text-espresso text-xs font-semibold">
              {typeInfo.ta} • Q{currentQ.question_number}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 text-xs font-semibold">
              {currentQ.marks} {currentQ.marks === 1 ? 'Mark' : 'Marks'}
            </span>
          </div>
          {currentQ.source_page && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <BookOpen className="w-3.5 h-3.5" /> PDF Page {currentQ.source_page}
            </span>
          )}
        </div>

        {currentQ.needs_review && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              <strong>Admin Review Note:</strong> {currentQ.review_note || 'This question is flagged for verification.'}
            </span>
          </div>
        )}

        {/* PDF Tamil Question Text */}
        <h2 className="text-base sm:text-xl font-bold text-slate-900 leading-relaxed break-words">
          {currentQ.question_text}
        </h2>

        {/* PDF Tamil MCQ Options */}
        {isMcq && currentQ.options && (
          <div className="space-y-3">
            {currentQ.options.map((opt) => {
              const isSelected = selectedOption === opt.key;
              const showCorrect = feedback && feedback.correct_answer === opt.key;
              const showWrong = feedback && !feedback.is_correct && isSelected;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={Boolean(feedback)}
                  onClick={() => setSelectedOption(opt.key)}
                  className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-start gap-3 ${showCorrect
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                    : showWrong
                      ? 'border-red-500 bg-red-50 text-red-950'
                      : isSelected
                        ? 'border-espresso bg-sand-selected text-espresso'
                        : 'border-sand-border hover:border-champagne bg-ivory'
                    }`}
                >
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 ${showCorrect
                      ? 'bg-emerald-600 text-white'
                      : showWrong
                        ? 'bg-red-600 text-white'
                        : isSelected
                          ? 'bg-espresso text-ivory'
                          : 'bg-sand-hover text-espresso'
                      }`}
                  >
                    {opt.display_key || opt.key}
                  </span>
                  <span className="pt-1 text-sm sm:text-base font-medium break-words min-w-0">
                    {opt.text}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* 3-Time Reading Session (Required before Fill-in-the-Blanks for 2M & 3M) */}
        {isReadingPhase && (
          <div className="rounded-2xl border-2 border-champagne/70 bg-ivory p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-espresso text-ivory text-xs font-bold">
                  <BookOpen className="w-3.5 h-3.5" /> Reading Session
                </span>
                <span className="text-xs sm:text-sm font-semibold text-espresso">
                  Read the complete answer 3 times before filling in the blanks
                </span>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold tabular-nums border ${allThreeRead
                  ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                  : 'bg-sand-selected border-champagne/60 text-espresso'
                  }`}
              >
                {readCount} / 3 Completed
              </span>
            </div>

            {easyReadingAnswerText.trim() && (
              <div className="rounded-xl border border-amber-300/80 bg-amber-50/75 p-4 sm:p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-amber-950 uppercase tracking-wide flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    Easy Understanding Answer • எளிய விளக்கம்
                  </div>
                  <span className="text-[11px] font-medium text-amber-900">
                    For easy understanding
                  </span>
                </div>
                <RichAnswerText text={easyReadingAnswerText} className="text-sm sm:text-base" />
              </div>
            )}

            <div className="rounded-xl border border-sand-border bg-cream p-4 sm:p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-espresso-secondary uppercase tracking-wide">
                  Complete Answer
                </div>
                <span className="text-[11px] font-medium text-espresso-secondary">
                  Official textbook answer (used for fill-in-the-blanks)
                </span>
              </div>
              <RichAnswerText text={readingAnswerText} className="text-sm sm:text-base" />
            </div>

            <div className="space-y-3">
              <div className="text-xs font-semibold text-espresso-secondary">
                Tick each checkbox after reading the answer once:
              </div>
              <div className="grid sm:grid-cols-3 gap-2.5">
                {READING_CHECKBOX_LABELS.map((label, idx) => {
                  const checked = readingChecks[idx];
                  return (
                    <label
                      key={label}
                      className={`flex items-center gap-3 p-3.5 rounded-xl border-2 cursor-pointer transition-all select-none ${checked
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold'
                        : 'border-sand-border bg-cream hover:border-champagne text-espresso'
                        }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setReadingChecks((prev) => {
                            const next: [boolean, boolean, boolean] = [
                              prev[0],
                              prev[1],
                              prev[2],
                            ];
                            next[idx] = !next[idx];
                            return next;
                          })
                        }
                        className="w-4 h-4 shrink-0"
                      />
                      <span className="text-sm font-semibold">{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {allThreeRead ? (
              <button
                type="button"
                onClick={() => setReadingDone(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold btn-primary"
              >
                <CheckCircle2 className="w-4 h-4" />
                Done Reading
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <p className="text-xs text-espresso-secondary">
                Tick all 3 checkboxes above to display the <strong>Done Reading</strong> button and unlock the fill-in-the-blanks activity.
              </p>
            )}
          </div>
        )}

        {/* Interactive Click-to-Place Blank-Filling Activity */}
        {!isReadingPhase && isInteractive2M && interactiveSpec && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-ivory border border-sand-border rounded-xl px-3.5 py-2.5">
              <div>
                <div className="text-xs sm:text-sm font-bold text-espresso">
                  Complete the Answer ({interactiveSpec.blank_count}{' '}
                  {interactiveSpec.blank_count === 1 ? 'Blank' : 'Blanks'})
                </div>
                <div className="text-[11px] text-slate-600">
                  {selectedChip
                    ? `Selected "${selectedChip.text}" — now tap a blank box above to place it.`
                    : activeBlankIdx !== null
                      ? `Blank #${activeBlankIdx + 1} selected — tap an option below to fill it.`
                      : 'Tap an option below and tap a blank box above to place it (tap a filled box to remove).'}
                </div>
              </div>
              {filledBlanksCount > 0 && !feedback && (
                <button
                  type="button"
                  onClick={() => {
                    setPlacedChips({});
                    setSelectedChip(null);
                    setActiveBlankIdx(null);
                  }}
                  className="text-xs font-semibold text-slate-600 hover:text-red-600 underline shrink-0"
                >
                  Clear All
                </button>
              )}
            </div>

            {/* Answer Blank Area */}
            {interactiveSpec.template_kind === 'list' ? (
              <div className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5">
                {interactiveSpec.segments.map((seg) => {
                  const bIdx = seg.blank_index ?? 0;
                  const placed = placedChips[bIdx];
                  const isTarget = activeBlankIdx === bIdx;
                  const iFb = feedback?.interactive_feedback;
                  const placedNorm = placed?.text.trim().replace(/\s+/g, ' ') || '';
                  const slotCorrect = feedback
                    ? iFb?.evaluation_mode === 'ordered'
                      ? Boolean(iFb.items?.find((it) => it.blank_number === bIdx + 1)?.is_correct)
                      : iFb?.evaluation_mode === 'unordered'
                        ? Boolean(placedNorm && iFb.correct_picks?.includes(placedNorm))
                        : feedback.is_correct
                    : false;
                  return (
                    <div key={bIdx} className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-lg bg-espresso text-ivory text-xs font-bold flex items-center justify-center shrink-0">
                        {bIdx + 1}
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(feedback)}
                        onClick={() => handleBlankClick(bIdx)}
                        aria-label={`Blank ${bIdx + 1}${placed ? `: ${placed.text} (click to remove)` : ' (empty)'}`}
                        className={`flex-1 min-h-[44px] px-4 py-2 rounded-xl border-2 text-left text-sm sm:text-base font-semibold transition-all flex items-center justify-between gap-2 ${feedback
                          ? slotCorrect
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : 'border-red-400 bg-red-50 text-red-950'
                          : placed
                            ? 'border-espresso bg-sand-selected text-espresso shadow-sm hover:border-red-400'
                            : isTarget || selectedChip
                              ? 'border-amber-500 border-dashed bg-amber-50/70 text-amber-800 animate-pulse'
                              : 'border-champagne border-dashed bg-ivory text-taupe hover:border-espresso'
                          }`}
                      >
                        <span className="break-words min-w-0">
                          {placed ? placed.text : `Click to place Answer #${bIdx + 1}`}
                        </span>
                        {placed && !feedback && (
                          <X className="w-4 h-4 text-slate-400 hover:text-red-600 shrink-0" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-6 text-sm sm:text-lg leading-[2.5] text-slate-900">
                {interactiveSpec.segments.map((seg, i) => {
                  if (seg.type === 'text') {
                    return (
                      <span key={i} className="break-words">
                        {seg.content}{' '}
                      </span>
                    );
                  }
                  const bIdx = seg.blank_index ?? 0;
                  const placed = placedChips[bIdx];
                  const isTarget = activeBlankIdx === bIdx;
                  const iFb = feedback?.interactive_feedback;
                  const slotCorrect = feedback
                    ? iFb?.evaluation_mode === 'ordered'
                      ? Boolean(iFb.items?.find((it) => it.blank_number === bIdx + 1)?.is_correct)
                      : feedback.is_correct
                    : false;
                  return (
                    <React.Fragment key={i}>
                      <button
                        type="button"
                        disabled={Boolean(feedback)}
                        onClick={() => handleBlankClick(bIdx)}
                        aria-label={`Blank ${bIdx + 1}${placed ? `: ${placed.text} (click to remove)` : ' (empty)'}`}
                        className={`inline-flex items-center gap-1.5 align-middle min-w-[110px] max-w-full px-3 py-1 my-0.5 mx-1 rounded-lg border-2 text-sm sm:text-base font-bold transition-all ${feedback
                          ? slotCorrect
                            ? 'border-emerald-500 bg-emerald-100 text-emerald-950'
                            : 'border-red-400 bg-red-100 text-red-950'
                          : placed
                            ? 'border-espresso bg-sand-selected text-espresso shadow-sm hover:border-red-400'
                            : isTarget || selectedChip
                              ? 'border-amber-500 border-dashed bg-amber-50 text-amber-800'
                              : 'border-champagne border-dashed bg-ivory text-taupe hover:border-espresso'
                          }`}
                      >
                        <span className="break-words">
                          {placed ? placed.text : `Blank ${bIdx + 1}`}
                        </span>
                        {placed && !feedback && <X className="w-3.5 h-3.5 text-espresso-secondary shrink-0" />}
                      </button>{' '}
                    </React.Fragment>
                  );
                })}
              </div>
            )}

            {/* Available Answer Options Pool Below */}
            {!feedback && (
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Available Answer Options ({interactiveSpec.options.length - usedChipIds.size} available)
                </div>
                <div className="flex flex-wrap gap-2.5 p-3.5 sm:p-4 rounded-xl border border-slate-200 bg-white min-h-[60px] items-center">
                  {interactiveSpec.options.filter((opt) => !usedChipIds.has(opt.id)).length === 0 ? (
                    <span className="text-xs text-slate-500">
                      All options placed above — tap any filled blank to remove or swap.
                    </span>
                  ) : (
                    interactiveSpec.options
                      .filter((opt) => !usedChipIds.has(opt.id))
                      .map((chip) => {
                        const isChosen = selectedChip?.id === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => handleChipClick(chip)}
                            className={`px-3.5 py-2 rounded-xl border-2 text-xs sm:text-sm font-semibold transition-all ${isChosen
                              ? 'border-espresso bg-espresso text-ivory shadow-md ring-2 ring-champagne'
                              : 'border-sand-border bg-ivory hover:border-champagne hover:bg-sand-hover text-espresso'
                              }`}
                          >
                            {chip.text}
                          </button>
                        );
                      })
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {!feedback && (
                <button
                  type="button"
                  disabled={submitting || !allInteractiveBlanksFilled}
                  onClick={() => void submitAnswer()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold btn-primary disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {allInteractiveBlanksFilled
                    ? 'Submit Answer'
                    : interactiveSpec.blank_count === 1
                      ? 'Place Answer in the Blank (1 Left)'
                      : `Place Answers in All Blanks (${interactiveSpec.blank_count - filledBlanksCount} Left)`}
                </button>
              )}

              {!feedback && interactiveSpec.hints && (
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold border transition-colors ${showHint
                    ? 'bg-amber-100 border-amber-400 text-amber-950'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                >
                  <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
                  {showHint ? 'Hide Hint' : 'Show Hint'}
                </button>
              )}
            </div>

            {!feedback && showHint && interactiveSpec.hints && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                  <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
                  Question Hint
                </div>
                <p className="text-xs sm:text-sm text-amber-950 font-medium">
                  {interactiveSpec.hints.summary}
                </p>
                {interactiveSpec.hints.clues.length > 0 && (
                  <ul className="space-y-1 text-xs text-amber-900 list-disc pl-5">
                    {interactiveSpec.hints.clues.map((clue, ci) => (
                      <li key={ci}>{clue}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {/* 2-Mark & 3-Mark Answer-First -> Show Answer -> Point/Line-by-Line Yes/No Checklist */}
        {!isReadingPhase && isPointChecklist && (
          <div className="space-y-4">
            {!pointChecklistShown && !feedback ? (
              <div className="rounded-xl border border-sand-border bg-ivory p-4 sm:p-5 space-y-4">
                <div className="space-y-1">
                  <div className="text-xs sm:text-sm font-bold text-espresso">
                    Answer the Question First
                  </div>
                  <p className="text-xs sm:text-sm text-espresso-secondary">
                    Answer this {currentQ.question_type === 'very_short' ? '2-mark' : '3-mark'} question first, then click{' '}
                    <span className="font-semibold text-espresso">Show Answer</span> to check{' '}
                    {answerPoints.length <= 2 ? 'line-by-line' : 'point-by-point'} and mark Yes or No.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setPointChecklistShown(true)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold btn-primary"
                >
                  <Eye className="w-4 h-4" />
                  Show Answer
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-ivory border border-sand-border rounded-xl px-3.5 py-2.5">
                  <div>
                    <div className="text-xs sm:text-sm font-bold text-espresso">
                      {answerPoints.length <= 2
                        ? `Answer ${answerPoints.length === 1 ? 'Line (1 Line)' : 'Lines (2 Lines)'}`
                        : `Answer Points (${answerPoints.length} Points)`}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {answerPoints.length <= 2
                        ? 'Check line-by-line as answered — tick Yes if said correctly or No if missed.'
                        : 'Check each point as answered — tick Yes if said correctly or No if missed.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                      {yesTickCount} Yes
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-800">
                      {noTickCount} No
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {answerPoints.map((pt, idx) => {
                    const status = pointChecks[idx];
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl border-2 p-3.5 sm:p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${status === 'yes'
                          ? 'border-emerald-400 bg-emerald-50/70'
                          : status === 'no'
                            ? 'border-red-400 bg-red-50/70'
                            : 'border-slate-200 bg-slate-50/50'
                          }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-lg bg-espresso text-ivory text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <p className="text-sm sm:text-base font-medium text-slate-900 whitespace-pre-line break-words min-w-0">
                            {pt}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          <button
                            type="button"
                            disabled={Boolean(feedback)}
                            onClick={() =>
                              setPointChecks((prev) => ({ ...prev, [idx]: 'yes' }))
                            }
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold border-2 transition-all ${status === 'yes'
                              ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                              : 'bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                              } disabled:opacity-75`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Yes
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(feedback)}
                            onClick={() =>
                              setPointChecks((prev) => ({ ...prev, [idx]: 'no' }))
                            }
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold border-2 transition-all ${status === 'no'
                              ? 'bg-red-600 border-red-600 text-white shadow-sm'
                              : 'bg-white border-red-300 text-red-700 hover:bg-red-50'
                              } disabled:opacity-75`}
                          >
                            <X className="w-3.5 h-3.5" />
                            No
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {!feedback && (
                    <button
                      type="button"
                      disabled={submitting || remainingPointsToTick > 0}
                      onClick={() => void submitAnswer()}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold btn-primary disabled:opacity-50"
                    >
                      {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      {remainingPointsToTick > 0
                        ? answerPoints.length === 1
                          ? 'Tick Yes or No to Save'
                          : `Tick Yes or No for All ${answerPoints.length <= 2 ? 'Lines' : 'Points'} (${remainingPointsToTick} Left)`
                        : `Save Check (${yesTickCount} Yes, ${noTickCount} No)`}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={loadingReveal}
                    onClick={() => void toggleRevealSourceAnswer()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-sand-selected hover:bg-champagne text-espresso text-sm font-semibold border border-champagne transition-colors disabled:opacity-60"
                  >
                    {loadingReveal ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : revealedAnswer ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                    {revealedAnswer ? 'Hide Full Source Formatting' : 'View Full Source Formatting'}
                  </button>
                </div>

                {revealedAnswer && revealedAnswerText && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 sm:p-5">
                    <div className="text-xs font-bold text-espresso mb-2">
                      Source Study Material Answer:
                    </div>
                    <RichAnswerText text={revealedAnswerText} className="text-sm" />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 5-Mark Long Answer (and fallback ordinary descriptive) Interface */}
        {!isReadingPhase && !isMcq && !isPointChecklist && !isInteractive2M && (
          <div className="space-y-4">
            <textarea
              value={descriptiveInput}
              disabled={Boolean(feedback)}
              onChange={(e) => setDescriptiveInput(e.target.value)}
              rows={currentQ.question_type === 'long' ? 7 : 4}
              placeholder="Write your practice answer in Tamil here (or reveal the official textbook answer directly to self-assess)..."
              className="w-full p-4 rounded-xl border border-sand-border bg-ivory text-sm"
            />
            {!revealedAnswer && !feedback && (
              <button
                type="button"
                disabled={loadingReveal}
                onClick={() => void toggleRevealSourceAnswer()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sand-selected hover:bg-champagne text-espresso text-sm font-semibold border border-champagne transition-colors disabled:opacity-60"
              >
                {loadingReveal ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                Reveal Source Answer
              </button>
            )}
            {revealedAnswer && !feedback && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                {revealedAnswerText && (
                  <div className="bg-white rounded-xl p-4 border border-slate-200">
                    <div className="text-xs font-bold text-espresso mb-2">
                      Source Study Material Answer:
                    </div>
                    <RichAnswerText text={revealedAnswerText} className="text-sm" />
                  </div>
                )}
                <p className="text-xs text-slate-600">
                  Compare your response with the source answer above and mark whether you mastered it or want it added to the retry queue.
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    disabled={submitting}
                    onClick={() => submitAnswer(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Got It Right
                  </button>
                  <button
                    disabled={submitting}
                    onClick={() => submitAnswer(false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
                  >
                    <RefreshCw className="w-4 h-4" /> Add to Retry Queue
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Submit button for MCQ */}
        {isMcq && !feedback && (
          <button
            disabled={submitting || !selectedOption}
            onClick={() => submitAnswer()}
            className="w-full sm:w-auto px-8 py-3.5 text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2 btn-primary"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Submit Answer
          </button>
        )}

        {/* Instant Feedback Panel (Green / Red) */}
        {feedback && (
          <div
            className={`rounded-2xl border-2 p-5 space-y-4 ${feedback.is_correct
              ? 'bg-emerald-50 border-emerald-400'
              : 'bg-red-50 border-red-400'
              }`}
          >
            <div className="flex items-start gap-3">
              {feedback.is_correct ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
              )}
              <div>
                <h3
                  className={`font-bold text-base ${feedback.is_correct ? 'text-emerald-900' : 'text-red-900'
                    }`}
                >
                  {feedback.is_correct ? 'Correct Answer!' : 'Incorrect Answer'}
                </h3>
                {feedback.added_to_retry_queue && (
                  <p className="text-xs text-red-800 font-medium mt-0.5">
                    {isMcqRounds
                      ? 'Marked for repeat — this incorrect question will be asked again in the next round.'
                      : 'This question has been added to the retry queue. You must answer all 5 questions in this batch correctly before the next batch unlocks.'}
                  </p>
                )}
                {feedback.batch_completed && (
                  <p className="text-xs text-emerald-800 font-bold mt-1">
                    Batch {feedback.batch_completed} answers complete!
                    {feedback.session.pending_batch_match
                      ? ' Complete the Match the Correct Answer activity next to proceed.'
                      : feedback.batch_unlocked_next
                        ? ` Batch ${feedback.session.current_batch} is now unlocked!`
                        : ''}
                  </p>
                )}
              </div>
            </div>

            {!feedback.is_correct && feedback.interactive_feedback ? (
              <div className="bg-white rounded-xl p-4 border border-red-200 space-y-3">
                <div className="text-xs font-bold text-red-800">
                  Mistake Breakdown (What Went Wrong):
                </div>

                {feedback.interactive_feedback.evaluation_mode === 'ordered' &&
                  feedback.interactive_feedback.items && (
                    <div className="space-y-2">
                      {feedback.interactive_feedback.items.map((item) => (
                        <div
                          key={item.blank_number}
                          className={`rounded-lg border px-3 py-2 text-xs sm:text-sm flex flex-wrap items-start justify-between gap-2 ${item.is_correct
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                            : 'bg-red-50 border-red-200 text-red-950'
                            }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            {item.is_correct ? (
                              <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            ) : (
                              <X className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0 break-words">
                              <span className="font-bold mr-1.5">Blank #{item.blank_number}:</span>
                              {item.is_correct ? (
                                <span>
                                  Correct (<strong>{item.placed}</strong>)
                                </span>
                              ) : (
                                <span>
                                  You placed <strong className="line-through text-red-700">{item.placed}</strong>
                                  {' → '}Correct answer:{' '}
                                  <strong className="text-emerald-800">{item.expected}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                {feedback.interactive_feedback.evaluation_mode === 'unordered' && (
                  <div className="space-y-2.5 text-xs sm:text-sm">
                    {(feedback.interactive_feedback.wrong_picks?.length || 0) > 0 && (
                      <div className="rounded-lg bg-red-50 border border-red-200 p-3 space-y-1">
                        <div className="font-bold text-red-800">
                          Wrong choice(s) you picked (not in the textbook answer):
                        </div>
                        <ul className="list-disc pl-5 text-red-900 space-y-0.5">
                          {feedback.interactive_feedback.wrong_picks!.map((w, wi) => (
                            <li key={wi}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(feedback.interactive_feedback.missing_expected?.length || 0) > 0 && (
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 space-y-1">
                        <div className="font-bold text-emerald-800">
                          Missing correct point(s) you should place instead:
                        </div>
                        <ul className="list-disc pl-5 text-emerald-950 space-y-0.5">
                          {feedback.interactive_feedback.missing_expected!.map((m, mi) => (
                            <li key={mi}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(feedback.interactive_feedback.correct_picks?.length || 0) > 0 && (
                      <div className="text-xs text-slate-600">
                        Correctly chosen ({feedback.interactive_feedback.correct_picks!.length}):{' '}
                        <span className="font-medium text-emerald-800">
                          {feedback.interactive_feedback.correct_picks!.join(' • ')}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              feedback.explanation && (
                <div className="text-sm text-slate-800 bg-white/80 rounded-xl p-3.5 border border-slate-200/70">
                  {feedback.explanation}
                </div>
              )
            )}

            {feedback.answer_text && (
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-bold text-espresso mb-2">
                  Source Study Material Answer:
                </div>
                <RichAnswerText text={feedback.answer_text} className="text-sm" />
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                onClick={handleNextQuestion}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold btn-primary"
              >
                {feedback.round_summary
                  ? `View Round ${feedback.round_summary.round_number} Summary (${feedback.round_summary.total_in_round} Questions)`
                  : feedback.batch_summary
                    ? `View Batch ${feedback.batch_summary.batch_number} Summary (${feedback.batch_summary.total_questions} Questions)`
                    : feedback.session.pending_batch_match
                      ? `Start Match the Correct Answer (Batch ${feedback.session.pending_batch_match.batch_number})`
                      : feedback.session_completed
                        ? 'View Results'
                        : 'Next Question'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="text-center">
        <Link to="/dashboard" className="text-xs text-espresso-secondary hover:text-espresso underline">
          Return to Dashboard (progress is saved automatically)
        </Link>
      </div>
    </div>
  );
};
