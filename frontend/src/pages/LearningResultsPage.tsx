import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Award, CheckCircle2, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { LearningResultSummary } from '../types';

export const LearningResultsPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<LearningResultSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!sessionId) return;
    apiRequest<LearningResultSummary>(`/api/learning/sessions/${sessionId}/result`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [sessionId]);

  const practiceIncorrect = async () => {
    const res = await apiRequest<{ id: string }>('/api/learning/retry', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    navigate(`/learning/session/${res.id}`);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-navy-800">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading results...</span>
      </div>
    );
  }

  if (!data) {
    return <div className="text-red-600 p-6">Unable to load learning results.</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-navy-900 text-white rounded-3xl p-8 text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center mx-auto">
          <Award className="w-8 h-8 text-emerald-400" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold">Learning Session Completed!</h1>
        <p className="text-navy-200 text-sm">
          You have answered all {data.total_questions} questions correctly at least once.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Metric label="Total Questions" value={data.total_questions} />
        <Metric label="First-Attempt Correct" value={data.first_attempt_correct} tone="text-emerald-700" />
        <Metric label="Required Retries" value={data.questions_requiring_retries} tone="text-amber-700" />
        <Metric label="Accuracy" value={`${data.accuracy_percentage}%`} tone="text-navy-900" />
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

      <div className="flex flex-wrap gap-3 justify-center">
        {data.questions_requiring_retries > 0 && (
          <button
            onClick={practiceIncorrect}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
          >
            <RefreshCw className="w-4 h-4" /> Practice Incorrect Questions Again
          </button>
        )}
        <Link
          to="/learning/setup"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold"
        >
          <RotateCcw className="w-4 h-4" /> Restart / Choose Another Chapter
        </Link>
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold"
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
  tone = 'text-navy-900',
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-5 text-center">
    <div className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
    <div className="text-xs text-slate-600 mt-1">{label}</div>
  </div>
);
