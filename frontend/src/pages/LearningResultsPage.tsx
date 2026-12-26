import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Award, BookOpen, CheckCircle2, Loader2, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { CelebrationEffects } from '../components/CelebrationEffects';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { LearningResultSummary, LearningSessionState } from '../types';

export const LearningResultsPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState<LearningResultSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [replayCount, setReplayCount] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    setActionError(null);
    apiRequest<LearningResultSummary>(`/api/learning/sessions/${sessionId}/result`)
      .then(setData)
      .catch((err) => setActionError((err as Error).message || 'Unable to load learning results.'))
      .finally(() => setLoading(false));
  }, [sessionId]);

  const practiceIncorrect = async () => {
    if (!sessionId || retrying || restarting) return;
    setActionError(null);
    setRetrying(true);
    try {
      const res = await apiRequest<LearningSessionState>('/api/learning/retry', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId }),
      });
      if (!res?.id || res.id === sessionId || res.session_status === 'completed') {
        setActionError(
          'Unable to launch a new retry session for those incorrect questions. Please refresh and try again.'
        );
        return;
      }
      navigate(`/learning/session/${res.id}`);
    } catch (err) {
      setActionError((err as Error).message || 'Unable to start incorrect questions retry.');
    } finally {
      setRetrying(false);
    }
  };

  const restartSamePractice = async () => {
    if (!data || retrying || restarting) return;
    setActionError(null);
    setRestarting(true);
    try {
      const res = await apiRequest<LearningSessionState>('/api/learning/start', {
        method: 'POST',
        body: JSON.stringify({
          chapter_id: data.chapter_id ?? null,
          chapter_ids: data.chapter_ids ?? [],
          question_types:
            data.question_types && data.question_types.length > 0
              ? data.question_types
              : ['mcq', 'very_short', 'short', 'long'],
          mode: data.mode || 'standard',
          shuffle_mode: data.shuffle_mode || 'original',
          restart: true,
        }),
      });
      if (!res?.id || res.id === sessionId || res.session_status === 'completed') {
        setActionError('Unable to start a fresh practice session. Please refresh and try again.');
        return;
      }
      navigate(`/learning/session/${res.id}`);
    } catch (err) {
      setActionError((err as Error).message || 'Unable to restart this practice session.');
    } finally {
      setRestarting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-espresso">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading results...</span>
      </div>
    );
  }

  if (!data) {
    return <div className="text-red-600 p-6">Unable to load learning results.</div>;
  }

  const firstName = (user?.full_name || 'Student').trim().split(/\s+/)[0];
  const greetingTitle =
    data.accuracy_percentage >= 100
      ? `வாழ்த்துக்கள், ${firstName}! 100% Mastery!`
      : data.accuracy_percentage >= 80
        ? `சிறப்பு, ${firstName}! Great Work!`
        : `வாழ்த்துக்கள், ${firstName}! Well Done!`;
  const greetingNote =
    data.accuracy_percentage >= 100
      ? `You answered every single question cleanly on your first try across all ${data.total_questions} items.`
      : `You completed all ${data.total_questions} questions in this topic — every retry helped lock it in!`;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <CelebrationEffects triggerKey={`${data.session_id}-${replayCount}`} intensity="high" />

      <div className="bg-espresso text-ivory rounded-3xl p-6 sm:p-8 text-center space-y-3 shadow-editorial-lg animate-celebration-pop relative overflow-hidden">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-champagne/25 border border-champagne/50 text-champagne text-xs font-bold">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{greetingTitle}</span>
        </div>
        <div className="w-14 h-14 rounded-2xl bg-champagne/20 border border-champagne/40 flex items-center justify-center mx-auto">
          <Award className="w-8 h-8 text-champagne" />
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ivory">Learning Session Completed!</h1>
        <p className="text-[#E3D8CA] text-sm max-w-xl mx-auto">
          {greetingNote}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {data.completed_chapters.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {data.completed_chapters.length} Chapter Topic{data.completed_chapters.length > 1 ? 's' : ''} 100% Mastered
            </span>
          )}
          <button
            type="button"
            onClick={() => setReplayCount((c) => c + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-ivory text-xs font-semibold transition-colors"
          >
            <Sparkles className="w-3 h-3 text-champagne" />
            Celebrate Again
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Metric label="Total Questions" value={data.total_questions} />
        <Metric label="First-Attempt Correct" value={data.first_attempt_correct} tone="text-emerald-700" />
        <Metric label="Required Retries" value={data.questions_requiring_retries} tone="text-amber-700" />
        <Metric label="Accuracy" value={`${data.accuracy_percentage}%`} tone="text-espresso" />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-6">
        <div className="text-sm text-slate-700 mb-4">
          Total Attempts: <strong className="tabular-nums">{data.total_attempts}</strong>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <h3 className="font-bold text-emerald-800 text-sm mb-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Completed Chapters ({data.completed_chapters.length})
            </h3>
            {data.completed_chapters.length === 0 ? (
              <p className="text-xs text-slate-500">No chapters are 100% completed yet.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {data.completed_chapters.map((c) => (
                  <li key={c.id} className="px-3 py-2 rounded-lg bg-emerald-50 text-emerald-900 font-medium">
                    Chapter {c.chapter_number} – {c.tamil_title}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="font-bold text-slate-800 text-sm mb-2">
              Remaining Chapters ({data.remaining_chapters.length})
            </h3>
            <ul className="space-y-1.5 text-xs max-h-56 overflow-y-auto pr-1">
              {data.remaining_chapters.map((c) => (
                <li key={c.id} className="px-3 py-2 rounded-lg bg-slate-50 text-slate-700">
                  Chapter {c.chapter_number} – {c.tamil_title}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 text-center">
          {actionError}
        </div>
      )}

      <div className="flex flex-wrap gap-3 justify-center">
        {data.questions_requiring_retries > 0 && (
          <button
            type="button"
            disabled={retrying || restarting}
            onClick={practiceIncorrect}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-60"
          >
            {retrying ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Practice Incorrect Questions Again ({data.questions_requiring_retries})
          </button>
        )}
        <button
          type="button"
          disabled={retrying || restarting}
          onClick={restartSamePractice}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold btn-primary disabled:opacity-60"
        >
          {restarting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
          Restart Same Practice
        </button>
        <Link
          to="/learning/setup"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-champagne bg-sand-selected hover:bg-champagne text-espresso text-sm font-semibold"
        >
          <BookOpen className="w-4 h-4" /> Choose Another Chapter
        </Link>
        <Link
          to="/dashboard"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-sand-border bg-white hover:bg-ivory text-espresso text-sm font-semibold"
        >
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
};

const Metric: React.FC<{ label: string; value: string | number; tone?: string }> = ({
  label,
  value,
  tone = 'text-espresso',
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-5 text-center">
    <div className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
    <div className="text-xs text-slate-600 mt-1">{label}</div>
  </div>
);
