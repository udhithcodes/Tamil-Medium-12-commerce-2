import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  ChevronRight,
  ClipboardList,
  Database,
  Download,
  FileSearch,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import {
  AdminStudentDetailModal,
  formatRelativeActivity,
  sanitizeCsvCell,
} from '../components/AdminStudentDetailModal';
import type { AdminOverview, AdminStudentSummary } from '../types/admin';
import { formatDateTime } from '../utils/format';

type StudentFilter = 'all' | 'with_exams' | 'active_learners' | 'needs_attention';
type StudentSort = 'last_active' | 'learning' | 'exams_attended' | 'avg_score' | 'name';

export const AdminDashboardPage: React.FC = () => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [students, setStudents] = useState<AdminStudentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StudentFilter>('all');
  const [sortBy, setSortBy] = useState<StudentSort>('last_active');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [ov, st] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<{ students: AdminStudentSummary[] }>('/api/admin/students'),
      ]);
      setOverview(ov);
      setStudents(st.students);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin analytics');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const filterCounts = useMemo(() => {
    return {
      all: students.length,
      with_exams: students.filter((s) => s.exams_started > 0).length,
      active_learners: students.filter((s) => s.completed_questions > 0 || s.total_learning_attempts > 0).length,
      needs_attention: students.filter(
        (s) =>
          (s.completed_questions === 0 && s.exams_started === 0) ||
          (s.average_exam_percentage !== null && s.average_exam_percentage < 50) ||
          s.retry_queue_pending > 0
      ).length,
    };
  }, [students]);

  const visibleStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = students.filter((s) => {
      if (q) {
        const match =
          (s.full_name || '').toLowerCase().includes(q) ||
          (s.email || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (filter === 'with_exams') return s.exams_started > 0;
      if (filter === 'active_learners') {
        return s.completed_questions > 0 || s.total_learning_attempts > 0;
      }
      if (filter === 'needs_attention') {
        return (
          (s.completed_questions === 0 && s.exams_started === 0) ||
          (s.average_exam_percentage !== null && s.average_exam_percentage < 50) ||
          s.retry_queue_pending > 0
        );
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'learning') {
        if (b.learning_percentage !== a.learning_percentage) {
          return b.learning_percentage - a.learning_percentage;
        }
        return b.total_learning_attempts - a.total_learning_attempts;
      }
      if (sortBy === 'exams_attended') {
        if (b.exams_completed !== a.exams_completed) return b.exams_completed - a.exams_completed;
        return b.exams_started - a.exams_started;
      }
      if (sortBy === 'avg_score') {
        const av = a.average_exam_percentage ?? -1;
        const bv = b.average_exam_percentage ?? -1;
        if (bv !== av) return bv - av;
        return b.exams_completed - a.exams_completed;
      }
      if (sortBy === 'name') {
        return (a.full_name || a.email).localeCompare(b.full_name || b.email);
      }
      // last_active default
      const at = a.last_active_at ? new Date(a.last_active_at).getTime() : 0;
      const bt = b.last_active_at ? new Date(b.last_active_at).getTime() : 0;
      if (bt !== at) return bt - at;
      return b.learning_percentage - a.learning_percentage;
    });

    return sorted;
  }, [students, search, filter, sortBy]);

  const handleExportClassCsv = () => {
    const header = [
      'Student Name',
      'Email',
      'Joined Date',
      'Last Active',
      'Completed Qs',
      'Total Qs',
      'Learning %',
      '1M Mastered',
      '2M Mastered',
      '3M Mastered',
      '5M Mastered',
      'Chapters Started',
      'Learning Attempts',
      'Learning Accuracy %',
      'Retry Queue Pending',
      'Real Exams Started',
      'Real Exams Completed',
      'Real Exams In Progress',
      'Latest Exam %',
      'Avg Exam %',
      'Best Exam %',
    ];
    const rows = visibleStudents.map((s) =>
      [
        s.full_name,
        s.email,
        formatDateTime(s.joined_at),
        formatDateTime(s.last_active_at),
        s.completed_questions,
        s.total_questions,
        `${s.learning_percentage}%`,
        `${s.category_progress.mcq.completed}/${s.category_progress.mcq.total}`,
        `${s.category_progress.very_short.completed}/${s.category_progress.very_short.total}`,
        `${s.category_progress.short.completed}/${s.category_progress.short.total}`,
        `${s.category_progress.long.completed}/${s.category_progress.long.total}`,
        `${s.chapters_started}/${s.total_chapters}`,
        s.total_learning_attempts,
        s.learning_accuracy_percentage !== null ? `${s.learning_accuracy_percentage}%` : '-',
        s.retry_queue_pending,
        s.exams_started,
        s.exams_completed,
        s.exams_in_progress,
        s.latest_exam_percentage !== null ? `${s.latest_exam_percentage}%` : '-',
        s.average_exam_percentage !== null ? `${s.average_exam_percentage}%` : '-',
        s.best_exam_percentage !== null ? `${s.best_exam_percentage}%` : '-',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );

    const csv = '\uFEFF' + [header.map(sanitizeCsvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `class-student-progress-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-espresso">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading admin analytics dashboard...</span>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="card-editorial p-6 border-red-200 bg-red-50 text-red-800 space-y-3">
        <p className="font-semibold">{error || 'Unable to load admin overview.'}</p>
        <button
          type="button"
          onClick={() => void loadData(false)}
          className="px-4 py-2 text-xs font-semibold btn-primary"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-espresso flex items-center gap-2.5">
            <ShieldCheck className="w-7 h-7 text-espresso" />
            Admin Dashboard
          </h1>
          <p className="text-sm text-espresso-secondary mt-0.5">
            Question bank verification, PDF extraction audit, and detailed student exam &amp; learning analytics.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold btn-outline bg-ivory"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <Link
            to="/admin/extraction"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold btn-secondary"
          >
            <FileSearch className="w-4 h-4" /> PDF Verification ({overview.flagged_for_review})
          </Link>
          <Link
            to="/admin/questions"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold btn-primary"
          >
            <Database className="w-4 h-4" /> Question Bank Management
          </Link>
        </div>
      </div>

      {/* Platform & Student Engagement KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <AdminStat
          label="Registered Students"
          value={overview.total_students}
          subtext={`${overview.active_students_7d} active in last 7 days`}
          icon={<Users className="w-4 h-4 text-espresso" />}
        />
        <AdminStat
          label="Real Exams Completed"
          value={overview.student_exams_completed}
          subtext={`${overview.student_exams_started} started by students • ${overview.in_progress_exams} active`}
          icon={<ClipboardList className="w-4 h-4 text-espresso" />}
        />
        <AdminStat
          label="Class Avg Exam Score"
          value={overview.average_exam_score !== null ? `${overview.average_exam_score}%` : '-'}
          subtext={`${overview.exams_pending_manual_grading} pending manual review`}
          tone={
            overview.average_exam_score !== null && overview.average_exam_score >= 60
              ? 'text-emerald-700'
              : 'text-espresso'
          }
          icon={<Award className="w-4 h-4 text-amber-700" />}
        />
        <AdminStat
          label="Learning Practice"
          value={overview.total_learning_attempts}
          subtext={
            overview.learning_accuracy_percentage !== null
              ? `${overview.learning_accuracy_percentage}% overall accuracy`
              : 'No attempts recorded'
          }
          tone="text-espresso"
          icon={<Target className="w-4 h-4 text-emerald-700" />}
        />

        <AdminStat
          label="Total Chapters"
          value={overview.total_chapters}
          subtext="TN Class 12 Commerce"
          icon={<BookOpen className="w-4 h-4 text-espresso-secondary" />}
        />
        <AdminStat
          label="Published Questions"
          value={overview.published_questions}
          subtext={`${overview.verified_questions} verified of ${overview.total_questions}`}
          tone="text-emerald-700"
        />
        <AdminStat
          label="Flagged for Review"
          value={overview.flagged_for_review}
          subtext="PDF extraction queue"
          tone={overview.flagged_for_review > 0 ? 'text-amber-700' : 'text-espresso'}
        />
        <AdminStat
          label="Pending Manual Grading"
          value={overview.exams_pending_manual_grading}
          subtext={`${overview.total_exams} total exam records`}
          tone={overview.exams_pending_manual_grading > 0 ? 'text-red-700' : 'text-espresso'}
        />
      </div>

      {overview.unverified_questions > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2.5 text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
            <span>
              <strong>{overview.unverified_questions}</strong> question(s) are not yet verified and are excluded from Real Exams.
            </span>
          </div>
          <Link to="/admin/extraction" className="text-xs font-bold text-amber-900 underline shrink-0">
            Review Now →
          </Link>
        </div>
      )}

      {/* Students Progress & Exam Tracking Section */}
      <div className="card-editorial p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-espresso flex items-center gap-2">
              <Users className="w-5 h-5 text-espresso" />
              Students Progress &amp; Exam Tracking
            </h2>
            <p className="text-xs text-espresso-secondary mt-0.5">
              Click any student row to inspect every exam attempt, marks breakdown, learning accuracy, and 28-chapter mastery.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportClassCsv}
            disabled={visibleStudents.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold btn-outline bg-ivory self-start lg:self-auto disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export Class CSV ({visibleStudents.length})
          </button>
        </div>

        {/* Search, Filter & Sort Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-ivory p-3 rounded-2xl border border-sand-border">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-taupe absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student by name or email..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-sand-border bg-cream"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${filterCounts.all})` },
                { id: 'with_exams', label: `Exams (${filterCounts.with_exams})` },
                { id: 'active_learners', label: `Active (${filterCounts.active_learners})` },
                { id: 'needs_attention', label: `Needs Attention (${filterCounts.needs_attention})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  filter === f.id
                    ? 'bg-espresso text-ivory'
                    : 'bg-cream border border-sand-border text-espresso-secondary hover:bg-sand-hover'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as StudentSort)}
            aria-label="Sort students"
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-sand-border bg-cream text-espresso"
          >
            <option value="last_active">Sort: Recently Active</option>
            <option value="learning">Sort: Learning Progress</option>
            <option value="exams_attended">Sort: Exams Attended</option>
            <option value="avg_score">Sort: Avg Exam Score</option>
            <option value="name">Sort: Name (A–Z)</option>
          </select>
        </div>

        {visibleStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-espresso-secondary bg-ivory rounded-2xl border border-sand-border">
            {students.length === 0
              ? 'No students have signed in yet.'
              : 'No students match your current search or filter.'}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-ivory border-b border-sand-border text-xs text-espresso-secondary">
                    <th className="py-3 px-3 text-left font-semibold">Student</th>
                    <th className="py-3 px-3 text-left font-semibold">Activity</th>
                    <th className="py-3 px-3 text-left font-semibold w-64">Learning Mastery &amp; Categories</th>
                    <th className="py-3 px-3 text-center font-semibold">Exams Attended</th>
                    <th className="py-3 px-3 text-center font-semibold">Exam Results</th>
                    <th className="py-3 px-3 text-right font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-border">
                  {visibleStudents.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => setSelectedStudentId(s.id)}
                      className="cursor-pointer hover:bg-sand-hover/65 transition-colors"
                    >
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-3">
                          {s.avatar_url ? (
                            <img
                              src={s.avatar_url}
                              alt={s.full_name}
                              className="w-9 h-9 rounded-full object-cover border border-sand-border shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-sand-selected border border-champagne/40 flex items-center justify-center text-xs font-bold text-espresso shrink-0">
                              {(s.full_name || s.email || 'S').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-espresso truncate">
                              {s.full_name || 'Student'}
                            </div>
                            <div className="text-xs text-espresso-secondary truncate">{s.email}</div>
                            <div className="text-[11px] text-taupe mt-0.5">
                              Joined {formatDateTime(s.joined_at)}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-xs">
                        <div className="font-semibold text-espresso">
                          {formatRelativeActivity(s.last_active_at)}
                        </div>
                        <div className="text-[11px] text-espresso-secondary mt-0.5 tabular-nums">
                          {s.total_learning_attempts} attempts
                          {s.learning_accuracy_percentage !== null && (
                            <span className="text-emerald-700 font-semibold">
                              {' '}
                              • {s.learning_accuracy_percentage}% acc
                            </span>
                          )}
                        </div>
                        {s.retry_queue_pending > 0 && (
                          <span className="inline-flex mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-50 text-red-700 border border-red-200">
                            {s.retry_queue_pending} retry queued
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="flex items-center justify-between text-xs tabular-nums mb-1">
                          <span className="font-semibold text-espresso">
                            {s.completed_questions} / {s.total_questions}
                          </span>
                          <span className="font-bold text-espresso">{s.learning_percentage}%</span>
                        </div>
                        <div className="h-2 bg-sand-selected rounded-full overflow-hidden">
                          <div
                            className="h-full bg-espresso rounded-full transition-all"
                            style={{ width: `${Math.min(100, s.learning_percentage)}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px] text-espresso-secondary tabular-nums">
                          <span>1M: {s.category_progress.mcq.completed}/{s.category_progress.mcq.total}</span>
                          <span>•</span>
                          <span>2M: {s.category_progress.very_short.completed}/{s.category_progress.very_short.total}</span>
                          <span>•</span>
                          <span>3M: {s.category_progress.short.completed}/{s.category_progress.short.total}</span>
                          <span>•</span>
                          <span>5M: {s.category_progress.long.completed}/{s.category_progress.long.total}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-center tabular-nums">
                        <div className="font-bold text-espresso">
                          {s.exams_completed}{' '}
                          <span className="text-xs font-normal text-espresso-secondary">
                            completed
                          </span>
                        </div>
                        <div className="text-[11px] text-espresso-secondary mt-0.5">
                          {s.exams_started} total started
                        </div>
                        {s.exams_in_progress > 0 && (
                          <span className="inline-flex mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                            {s.exams_in_progress} in progress
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-center tabular-nums">
                        {s.latest_exam_percentage !== null ? (
                          <div>
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                                s.latest_exam_percentage >= 70
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : s.latest_exam_percentage >= 40
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-red-100 text-red-800'
                              }`}
                            >
                              Latest: {s.latest_exam_percentage}%
                            </span>
                            <div className="text-[11px] text-espresso-secondary mt-1">
                              Avg: {s.average_exam_percentage}% • Best: {s.best_exam_percentage}%
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-taupe">No exams submitted</span>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedStudentId(s.id);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-ivory border border-sand-border text-xs font-semibold text-espresso hover:bg-sand-selected transition-colors"
                        >
                          Details <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="lg:hidden space-y-3">
              {visibleStudents.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedStudentId(s.id)}
                  className="w-full text-left p-4 rounded-2xl bg-ivory border border-sand-border hover:bg-sand-hover/70 transition-colors space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-espresso truncate">
                        {s.full_name || 'Student'}
                      </div>
                      <div className="text-xs text-espresso-secondary truncate">{s.email}</div>
                      <div className="text-[11px] text-taupe mt-0.5">
                        Last active: {formatRelativeActivity(s.last_active_at)}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cream border border-sand-border text-[11px] font-semibold text-espresso shrink-0">
                      Details <ChevronRight className="w-3 h-3" />
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1 tabular-nums">
                      <span className="text-espresso-secondary">Learning Progress</span>
                      <span className="font-bold text-espresso">
                        {s.completed_questions}/{s.total_questions} ({s.learning_percentage}%)
                      </span>
                    </div>
                    <div className="h-2 bg-sand-selected rounded-full overflow-hidden">
                      <div
                        className="h-full bg-espresso rounded-full"
                        style={{ width: `${Math.min(100, s.learning_percentage)}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs tabular-nums">
                    <div className="p-2 rounded-xl bg-cream border border-sand-border">
                      <div className="font-bold text-espresso">
                        {s.learning_accuracy_percentage !== null
                          ? `${s.learning_accuracy_percentage}%`
                          : '-'}
                      </div>
                      <div className="text-[10px] text-espresso-secondary">Learn Acc</div>
                    </div>
                    <div className="p-2 rounded-xl bg-cream border border-sand-border">
                      <div className="font-bold text-espresso">
                        {s.exams_completed}/{s.exams_started}
                      </div>
                      <div className="text-[10px] text-espresso-secondary">Exams Done</div>
                    </div>
                    <div className="p-2 rounded-xl bg-cream border border-sand-border">
                      <div className="font-bold text-espresso">
                        {s.latest_exam_percentage !== null ? `${s.latest_exam_percentage}%` : '-'}
                      </div>
                      <div className="text-[10px] text-espresso-secondary">
                        {s.best_exam_percentage !== null
                          ? `Best ${s.best_exam_percentage}%`
                          : 'Latest Exam'}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Detailed Student Drill-Down Modal */}
      <AdminStudentDetailModal
        studentId={selectedStudentId}
        onClose={() => setSelectedStudentId(null)}
      />
    </div>
  );
};

const AdminStat: React.FC<{
  label: string;
  value: number | string;
  subtext?: string;
  tone?: string;
  icon?: React.ReactNode;
}> = ({ label, value, subtext, tone = 'text-espresso', icon }) => (
  <div className="card-editorial p-4 sm:p-5 flex flex-col justify-between">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-espresso-secondary">{label}</span>
      {icon && (
        <span className="w-7 h-7 rounded-lg bg-ivory border border-sand-border flex items-center justify-center shrink-0">
          {icon}
        </span>
      )}
    </div>
    <div className={`font-display text-2xl font-bold tabular-nums mt-2 ${tone}`}>{value}</div>
    {subtext && <div className="text-[11px] text-espresso-secondary mt-1">{subtext}</div>}
  </div>
);
