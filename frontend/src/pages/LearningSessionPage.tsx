import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Eye,
  Loader2,
  Lock,
  RefreshCw,
  Unlock,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { RichAnswerText } from '../components/RichAnswerText';
import type { LearningAnswerFeedback, LearningSessionState } from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/format';

export const LearningSessionPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();

  const [session, setSession] = useState<LearningSessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedOption, setSelectedOption] = useState<string>('');
  const [descriptiveInput, setDescriptiveInput] = useState<string>('');
  const [revealedAnswer, setRevealedAnswer] = useState<boolean>(false);
  const [revealedAnswerText, setRevealedAnswerText] = useState<string | null>(null);
  const [loadingReveal, setLoadingReveal] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<LearningAnswerFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftKey = `tn_learning_draft_${sessionId}`;

  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    apiRequest<LearningSessionState>(`/api/learning/resume?session_id=${sessionId}`)
      .then((s) => {
        if (s.session_status === 'completed') {
          navigate(`/learning/results/${s.id}`, { replace: true });
          return;
        }
        setSession(s);
        try {
          const raw = localStorage.getItem(draftKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed.question_id === s.current_question_id) {
              setSelectedOption(parsed.selectedOption || '');
              setDescriptiveInput(parsed.descriptiveInput || '');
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
          selectedOption,
          descriptiveInput,
        })
      );
    } catch {
      // ignore
    }
  }, [currentQ, selectedOption, descriptiveInput, draftKey]);

  const submitAnswer = async (selfAssessedCorrect?: boolean) => {
    if (!session || !currentQ) return;
    const isMcq = currentQ.question_type === 'mcq';
    const answerVal = isMcq ? selectedOption : descriptiveInput || '(Self-reviewed with source answer)';
    if (isMcq && !selectedOption) {
      setError('Please select an answer option.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<LearningAnswerFeedback>('/api/learning/answer', {
        method: 'POST',
        body: JSON.stringify({
          session_id: session.id,
          question_id: currentQ.id,
          selected_answer: answerVal,
          self_assessed_correct: selfAssessedCorrect,
          expected_version: session.version,
        }),
      });
      setFeedback(res);
      localStorage.removeItem(draftKey);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextQuestion = () => {
    if (!feedback) return;
    if (feedback.session_completed) {
      navigate(`/learning/results/${feedback.session.id}`);
      return;
    }
    setSession(feedback.session);
    setFeedback(null);
    setSelectedOption('');
    setDescriptiveInput('');
    setRevealedAnswer(false);
    setRevealedAnswerText(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-navy-800 gap-3">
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

  if (!session || !currentQ) {
    return null;
  }

  const isMcq = currentQ.question_type === 'mcq';
  const typeInfo = QUESTION_TYPE_LABELS[currentQ.question_type];
  const displaySession = feedback ? feedback.session : session;
  const retryCount = displaySession.retry_queue.length;
  const hasNextBatch = displaySession.current_batch < displaySession.total_batches;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Top Batch & Progress Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-navy-700">{session.chapter_title}</div>
            <div className="text-sm font-bold text-slate-900 mt-0.5">
              Batch {displaySession.current_batch} of {displaySession.total_batches}
              {displaySession.in_retry_phase && (
                <span className="ml-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-bold">
                  <RefreshCw className="w-3 h-3" /> Retry Queue
                </span>
              )}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">Overall Progress</div>
            <div className="text-base font-bold text-navy-900 tabular-nums">
              {displaySession.completed_count} / {displaySession.total_questions} ({displaySession.progress_percent}%)
            </div>
          </div>
        </div>

        {/* 5-Question Batch Visual Indicator */}
        <div className="flex flex-wrap items-center gap-2">
          {displaySession.batch_question_ids.map((qid, idx) => {
            const done = displaySession.batch_completed_ids.includes(qid);
            const inRetry = displaySession.retry_queue.includes(qid);
            const isCurrent = qid === currentQ.id && !feedback;
            return (
              <div
                key={qid}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                  done
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : inRetry
                      ? 'bg-red-50 border-red-400 text-red-700'
                      : isCurrent
                        ? 'bg-navy-800 border-navy-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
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

        {/* Overall Progress Track */}
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-navy-700 rounded-full transition-all duration-300"
            style={{ width: `${Math.min(100, displaySession.progress_percent)}%` }}
          />
        </div>
      </div>

      {/* Retry Queue Alert */}
      {retryCount > 0 && !feedback?.batch_unlocked_next && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>
            <strong>{retryCount}</strong> question(s) in the retry queue. The next batch will not unlock until all 5 questions in this batch are answered correctly.
          </span>
        </div>
      )}

      {/* Main Question Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 shadow-sm space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-bold">
              Chapter {currentQ.chapter_number}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-navy-50 text-navy-800 text-xs font-semibold">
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
                  className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-start gap-3 ${
                    showCorrect
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                      : showWrong
                        ? 'border-red-500 bg-red-50 text-red-950'
                        : isSelected
                          ? 'border-navy-700 bg-navy-50 text-navy-950'
                          : 'border-slate-200 hover:border-navy-300 bg-white'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 ${
                      showCorrect
                        ? 'bg-emerald-600 text-white'
                        : showWrong
                          ? 'bg-red-600 text-white'
                          : isSelected
                            ? 'bg-navy-800 text-white'
                            : 'bg-slate-100 text-slate-700'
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
        )}

        {/* Descriptive Question Interface */}
        {!isMcq && (
          <div className="space-y-4">
            <textarea
              value={descriptiveInput}
              disabled={Boolean(feedback)}
              onChange={(e) => setDescriptiveInput(e.target.value)}
              rows={currentQ.question_type === 'long' ? 7 : 4}
              placeholder="Write your practice answer in Tamil here (or reveal the official textbook answer directly to self-assess)..."
              className="w-full p-4 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
            />
            {!revealedAnswer && !feedback && (
              <button
                type="button"
                disabled={loadingReveal}
                onClick={async () => {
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
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-navy-50 hover:bg-navy-100 text-navy-800 text-sm font-semibold border border-navy-200 disabled:opacity-60"
              >
                {loadingReveal ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                Reveal Source Answer
              </button>
            )}
            {revealedAnswer && !feedback && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                {revealedAnswerText && (
                  <div className="bg-white rounded-xl p-4 border border-slate-200">
                    <div className="text-xs font-bold text-navy-800 mb-2">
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
            className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Submit Answer
          </button>
        )}

        {/* Instant Feedback Panel (Green / Red) */}
        {feedback && (
          <div
            className={`rounded-2xl border-2 p-5 space-y-4 ${
              feedback.is_correct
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
                  className={`font-bold text-base ${
                    feedback.is_correct ? 'text-emerald-900' : 'text-red-900'
                  }`}
                >
                  {feedback.is_correct ? 'Correct Answer!' : 'Incorrect Answer'}
                </h3>
                {feedback.added_to_retry_queue && (
                  <p className="text-xs text-red-800 font-medium mt-0.5">
                    This question has been added to the retry queue. You must answer all 5 questions in this batch correctly before the next batch unlocks.
                  </p>
                )}
                {feedback.batch_completed && (
                  <p className="text-xs text-emerald-800 font-bold mt-1">
                    Batch {feedback.batch_completed} completed!
                    {feedback.batch_unlocked_next && ` Batch ${feedback.session.current_batch} is now unlocked!`}
                  </p>
                )}
              </div>
            </div>

            {feedback.explanation && (
              <div className="text-sm text-slate-800 bg-white/80 rounded-xl p-3.5 border border-slate-200/70">
                {feedback.explanation}
              </div>
            )}

            {feedback.answer_text && (
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-bold text-navy-800 mb-2">
                  Source Study Material Answer:
                </div>
                <RichAnswerText text={feedback.answer_text} className="text-sm" />
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                onClick={handleNextQuestion}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold"
              >
                {feedback.session_completed ? 'View Results' : 'Next Question'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="text-center">
        <Link to="/dashboard" className="text-xs text-slate-500 hover:text-navy-800 underline">
          Return to Dashboard (progress is saved automatically)
        </Link>
      </div>
    </div>
  );
};
