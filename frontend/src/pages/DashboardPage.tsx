import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Loader2,
  Play,
  Trash2,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { DashboardProgress } from '../types';
import {
  clearLearningSessionDrafts,
  formatDateTime,
  formatLearningConfirmDetails,
  formatLearningProgressText,
  getInteractiveBadgeLabel,
  getMatchBadgeLabel,
  SHUFFLE_MODE_LABELS,
} from '../utils/format';

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dismissedResume, setDismissedResume] = useState(false);
  const [confirmDeleteLearning, setConfirmDeleteLearning] = useState(false);
  const [deletingLearning, setDeletingLearning] = useState(false);
  const [deleteLearningError, setDeleteLearningError] = useState<string | null>(null);

  const load = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await apiRequest<DashboardProgress>('/api/profile/progress');
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleDeleteActiveLearning = async () => {
    if (!data?.active_learning_id) return;
    const targetId = data.active_learning_id;
    setDeletingLearning(true);
    setDeleteLearningError(null);
    try {
      await apiRequest(`/api/learning/sessions/${targetId}`, { method: 'DELETE' });
      clearLearningSessionDrafts([targetId]);
      setConfirmDeleteLearning(false);
      await load(true);
    } catch (err) {
      setDeleteLearningError((err as Error).message);
      setConfirmDeleteLearning(false);
    } finally {
      setDeletingLearning(false);
    }
  };

  const handleSubmitActiveExam = async (examId: string) => {
    if (!window.confirm('Are you sure you want to submit this examination now?')) return;
    await apiRequest(`/api/exams/${examId}/submit`, { method: 'POST' });
    navigate(`/exam/results/${examId}`);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-espresso gap-3">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading dashboard...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-700 p-6 rounded-2xl">
        {error || 'Unable to load dashboard data.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Unfinished Real Exam Resume Banner */}
      {data.has_active_exam && data.active_exam_id && !dismissedResume && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-amber-950">
                Your previous examination is incomplete. Would you like to continue?
              </h3>
              <p className="text-sm text-amber-800 mt-0.5">
                {data.active_exam_title} — The server-side exam timer is still running.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link
              to={`/exam/take/${data.active_exam_id}`}
              className="px-4 py-2 text-xs font-semibold flex items-center gap-1.5 btn-primary"
            >
              <Play className="w-3.5 h-3.5" /> Continue Examination
            </Link>
            <button
              onClick={() => handleSubmitActiveExam(data.active_exam_id!)}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              Submit Examination
            </button>
            <button
              onClick={() => setDismissedResume(true)}
              className="px-3 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-medium hover:bg-amber-100"
            >
              Exit to Dashboard
            </button>
          </div>
        </div>
      )}

      {/* Unfinished Learning Session Resume Banner */}
      {data.has_active_learning && data.active_learning_id && (
        <div className="bg-ivory border border-champagne rounded-2xl p-4 space-y-2.5 shadow-editorial">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sand-selected flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5 text-espresso" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-espresso flex flex-wrap items-center gap-2">
                  <span>Unfinished Learning Session</span>
                  {(data.active_learning_summary?.mode === 'interactive_2m' ||
                    data.active_learning_summary?.mode === 'match_following') && (
                    <span className="px-2 py-0.5 rounded-full bg-sand-selected text-espresso border border-champagne/60 text-[10px] font-bold">
                      {data.active_learning_summary.mode === 'match_following'
                        ? getMatchBadgeLabel(data.active_learning_summary.question_types)
                        : getInteractiveBadgeLabel(data.active_learning_summary.question_types)}
                    </span>
                  )}
                  {data.active_learning_summary?.shuffle_mode &&
                    data.active_learning_summary.shuffle_mode !== 'original' && (
                      <span className="px-2 py-0.5 rounded-full bg-cream border border-sand-border text-espresso-secondary text-[10px] font-semibold">
                        {SHUFFLE_MODE_LABELS[data.active_learning_summary.shuffle_mode]?.title}
                      </span>
                    )}
                  {(data.unfinished_learning_count ?? 0) > 1 && (
                    <Link
                      to="/learning/setup"
                      className="px-2 py-0.5 rounded-full bg-cream border border-sand-border text-espresso hover:bg-sand-hover text-[10px] font-semibold"
                    >
                      {(data.unfinished_learning_count ?? 0)} saved in Setup
                    </Link>
                  )}
                </div>
                <p className="text-xs text-espresso-secondary mt-0.5 break-words">
                  {data.active_learning_summary ? (
                    <>
                      <span className="font-medium">{data.active_learning_summary.chapter_title}</span>
                      {' • '}
                      {formatLearningProgressText(data.active_learning_summary)}
                    </>
                  ) : (
                    'Continue from where you stopped.'
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={deletingLearning}
                onClick={() => {
                  setDeleteLearningError(null);
                  setConfirmDeleteLearning(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
              <Link
                to={`/learning/session/${data.active_learning_id}`}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap btn-primary"
              >
                Continue <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
          {deleteLearningError && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {deleteLearningError}
            </div>
          )}
        </div>
      )}

      {/* Welcome Hero */}
      <div className="bg-espresso text-ivory rounded-3xl p-5 sm:p-8 shadow-editorial-lg flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
        <div className="space-y-2 min-w-0">
          <p className="text-champagne text-xs font-semibold tracking-wider uppercase">
            Tamil Nadu Class 12 Commerce – Tamil Medium (2026–2027)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold break-words text-ivory">
            Welcome, {user?.full_name || 'Student'}!
          </h1>
          <p className="text-[#E3D8CA] text-sm max-w-xl leading-relaxed">
            Practice all {data.total_questions} official PDF questions across {data.total_chapters} chapters using the 5-question retry system, or take realistic timed examinations.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row flex-wrap gap-3 shrink-0 w-full lg:w-auto">
          <Link
            to={data.active_learning_id ? `/learning/session/${data.active_learning_id}` : '/learning/setup'}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold btn-secondary"
          >
            <GraduationCap className="w-4 h-4 shrink-0" />
            {data.active_learning_id ? 'Continue Learning' : 'Start Learning Exam'}
          </Link>
          <Link
            to="/exam/setup"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-ivory hover:bg-sand-hover text-espresso font-semibold text-sm transition-colors"
          >
            <ClipboardCheck className="w-4 h-4 shrink-0" />
            Start Real Exam
          </Link>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Chapters"
          sub="From PDF Study Material"
          value={data.total_chapters}
          icon={<BookOpen className="w-5 h-5 text-espresso" />}
          accent="bg-sand-selected"
        />
        <StatCard
          label="Available Questions"
          sub="Published Question Bank"
          value={data.total_questions}
          icon={<GraduationCap className="w-5 h-5 text-espresso" />}
          accent="bg-sand-hover"
        />
        <StatCard
          label="Overall Learning"
          sub="Completion Percentage"
          value={`${data.overall_learning_percentage}%`}
          icon={<TrendingUp className="w-5 h-5 text-emerald-700" />}
          accent="bg-emerald-50"
        />
        <StatCard
          label="Real Exams Taken"
          sub={`Avg Score: ${data.average_exam_percentage}%`}
          value={data.total_exams_taken}
          icon={<ClipboardCheck className="w-5 h-5 text-amber-700" />}
          accent="bg-amber-50"
        />
      </div>

      {/* Attempt Accuracy Strip */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 font-bold tabular-nums">
            {data.total_answered_attempts}
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">Questions Answered</div>
            <div className="text-xs text-slate-500">Total attempts recorded</div>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-5 flex items-center gap-4">
          <CheckCircle2 className="w-9 h-9 text-emerald-600 shrink-0" />
          <div>
            <div className="text-xl font-bold text-emerald-700 tabular-nums">{data.correct_answers}</div>
            <div className="text-xs text-slate-600">Correct Answers</div>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-red-200 p-5 flex items-center gap-4">
          <XCircle className="w-9 h-9 text-red-600 shrink-0" />
          <div>
            <div className="text-xl font-bold text-red-700 tabular-nums">{data.wrong_answers}</div>
            <div className="text-xs text-slate-600">Wrong Answers</div>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Chapter-wise progress */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-espresso">Chapter-wise Progress</h2>
              <p className="text-xs text-espresso-secondary">Click any chapter to begin or resume practice</p>
            </div>
            <Link to="/chapters" className="text-xs font-semibold text-espresso hover:text-champagne transition-colors">
              View All →
            </Link>
          </div>
          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {data.chapter_progress.map((ch) => (
              <Link
                key={ch.chapter_id}
                to={`/learning/setup?chapter=${ch.chapter_id}`}
                className="block p-3.5 rounded-xl border border-sand-border bg-ivory hover:border-champagne hover:bg-sand-hover transition-colors"
              >
                <div className="flex items-start justify-between gap-2 mb-1.5 min-w-0">
                  <span className="text-sm font-medium text-espresso min-w-0 break-words">
                    Chapter {ch.chapter_number} – {ch.tamil_title}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {ch.progress_percent >= 100 && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                        Completed ✓
                      </span>
                    )}
                    <span className="text-xs font-bold text-espresso tabular-nums">
                      {ch.progress_percent}%
                    </span>
                  </div>
                </div>
                <div className="w-full h-2 bg-sand-selected rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${ch.progress_percent >= 100 ? 'bg-emerald-500' : 'bg-espresso'
                      }`}
                    style={{ width: `${Math.min(100, ch.progress_percent)}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {ch.completed_questions} / {ch.total_questions} questions completed
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-espresso">Recent Activity</h2>
              <p className="text-xs text-espresso-secondary">Latest learning & exam records</p>
            </div>
            <Link to="/history" className="text-xs font-semibold text-espresso hover:text-champagne transition-colors">
              History →
            </Link>
          </div>
          {data.recent_activity.length === 0 ? (
            <div className="text-center py-10 text-espresso-secondary text-sm">
              No activity yet. Start a Learning Exam or Real Exam!
            </div>
          ) : (
            <div className="space-y-3">
              {data.recent_activity.map((act) => (
                <Link
                  key={`${act.type}-${act.id}`}
                  to={
                    act.type === 'learning'
                      ? act.status === 'completed'
                        ? `/learning/results/${act.id}`
                        : `/learning/session/${act.id}`
                      : act.status === 'in_progress'
                        ? `/exam/take/${act.id}`
                        : `/exam/results/${act.id}`
                  }
                  className="block p-3.5 rounded-xl bg-ivory hover:bg-sand-hover transition-colors border border-sand-border"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-espresso">
                      {act.type === 'learning' ? 'Learning Exam' : 'Real Exam'}
                    </span>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${act.status === 'completed' || act.status === 'submitted'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                        }`}
                    >
                      {act.status === 'in_progress' ? 'In Progress' : 'Completed'}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-800 mt-1 truncate">{act.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                    <span>
                      {act.type === 'learning'
                        ? `${act.completed}/${act.total} completed`
                        : act.percentage !== null && act.percentage !== undefined
                          ? `Score: ${act.score ?? 0}/${act.total_marks ?? 0} (${act.percentage}%)`
                          : 'Resume'}
                    </span>
                    <span>{formatDateTime(act.timestamp)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirmDeleteLearning}
        title="Delete unfinished learning session?"
        description="This will permanently delete this unfinished session and revert any attempt history recorded inside it from your Dashboard statistics."
        details={
          data.active_learning_summary
            ? formatLearningConfirmDetails(data.active_learning_summary)
            : null
        }
        confirmLabel="Delete Session"
        loading={deletingLearning}
        onCancel={() => setConfirmDeleteLearning(false)}
        onConfirm={handleDeleteActiveLearning}
      />
    </div>
  );
};

const StatCard: React.FC<{
  label: string;
  sub: string;
  value: string | number;
  icon: React.ReactNode;
  accent: string;
}> = ({ label, sub, value, icon, accent }) => (
  <div className="card-editorial p-5">
    <div className="flex items-center justify-between mb-3">
      <div className={`w-10 h-10 rounded-xl ${accent} flex items-center justify-center`}>{icon}</div>
    </div>
    <div className="font-display text-2xl font-bold text-espresso tabular-nums">{value}</div>
    <div className="text-sm font-medium text-espresso mt-0.5">{label}</div>
    <div className="text-[11px] text-espresso-secondary">{sub}</div>
  </div>
);
