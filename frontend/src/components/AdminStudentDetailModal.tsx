import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Target,
  X,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import type {
  AdminLearningSessionItem,
  AdminRealExamAttempt,
  AdminStudentChapterStat,
  AdminStudentDetail,
} from '../types/admin';
import {
  formatDateTime,
  formatLearningProgressText,
  formatTimer,
  getInteractiveBadgeLabel,
  getMatchBadgeLabel,
} from '../utils/format';

interface AdminStudentDetailModalProps {
  studentId: string | null;
  onClose: () => void;
}

type DetailTab = 'exams' | 'learning' | 'chapters';
type ChapterFilter = 'all' | 'not_started' | 'in_progress' | 'completed' | 'weak_exam';

const EXAM_MODE_LABELS: Record<string, string> = {
  all_mcq: 'All 1-Marks',
  '100_q': '100 Questions',
  '150_q': '150 Questions',
  full_syllabus: 'Full Syllabus',
  chapter_wise: 'Chapter-wise',
  custom: 'Custom Exam',
};

const CATEGORY_CARDS: Array<{
  key: 'mcq' | 'very_short' | 'short' | 'long';
  label: string;
  marks: string;
}> = [
  { key: 'mcq', label: 'Multiple Choice (MCQ)', marks: '1 Mark' },
  { key: 'very_short', label: 'Very Short Answer', marks: '2 Marks' },
  { key: 'short', label: 'Short Answer', marks: '3 Marks' },
  { key: 'long', label: 'Long Answer', marks: '5 Marks' },
];

export function formatRelativeActivity(iso?: string | null): string {
  if (!iso) return 'No activity yet';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '-';
  const diffMins = Math.floor((Date.now() - ts) / 60000);
  if (diffMins < 2) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return formatDateTime(iso);
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function getExamStatusBadge(exam: AdminRealExamAttempt): { label: string; cls: string } {
  if (exam.exam_status === 'submitted') {
    return { label: 'Submitted', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  }
  if (exam.exam_status === 'expired') {
    return { label: 'Time Expired', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
  }
  if (exam.is_timed_out) {
    return { label: 'Timed Out (Pending Sync)', cls: 'bg-red-100 text-red-800 border-red-200' };
  }
  return { label: 'In Progress', cls: 'bg-sand-selected text-espresso border-champagne/60' };
}

function getLearningModeTag(session: AdminLearningSessionItem): string {
  if (session.mode === 'interactive_2m') {
    return getInteractiveBadgeLabel(session.question_types);
  }
  if (session.mode === 'match_following') {
    return getMatchBadgeLabel(session.question_types);
  }
  if (session.mode === 'incorrect_only') return 'Incorrect Only';
  if (session.learning_flow === 'mcq_rounds') return '1M Round Mastery';
  return 'Standard 5-Batch';
}

export const AdminStudentDetailModal: React.FC<AdminStudentDetailModalProps> = ({
  studentId,
  onClose,
}) => {
  const [detail, setDetail] = useState<AdminStudentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('exams');
  const [chapterFilter, setChapterFilter] = useState<ChapterFilter>('all');

  useEffect(() => {
    if (!studentId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveTab('exams');
    setChapterFilter('all');

    apiRequest<AdminStudentDetail>(`/api/admin/students/${studentId}`)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load student details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId]);

  useEffect(() => {
    if (!studentId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studentId, onClose]);

  const filteredChapters = useMemo<AdminStudentChapterStat[]>(() => {
    if (!detail) return [];
    return detail.chapter_progress.filter((ch) => {
      if (chapterFilter === 'not_started') return ch.completed_questions === 0;
      if (chapterFilter === 'in_progress') {
        return ch.completed_questions > 0 && ch.completed_questions < ch.total_questions;
      }
      if (chapterFilter === 'completed') {
        return ch.total_questions > 0 && ch.completed_questions >= ch.total_questions;
      }
      if (chapterFilter === 'weak_exam') {
        return ch.exam_accuracy_percent !== null && ch.exam_accuracy_percent < 60;
      }
      return true;
    });
  }, [detail, chapterFilter]);

  const handleExportStudentReport = () => {
    if (!detail) return;
    const st = detail.student;
    const lines: string[] = [
      ['Section', 'Title / Item', 'Status', 'Marks / Progress', 'Accuracy / Score %', 'Correct', 'Wrong', 'Unanswered', 'Date / Updated'].map(sanitizeCsvCell).join(','),
    ];

    lines.push(
      [
        'Summary',
        `${st.full_name} (${st.email})`,
        `Joined ${formatDateTime(st.joined_at)}`,
        `${st.completed_questions}/${st.total_questions} (${st.learning_percentage}%)`,
        `Exam Avg ${st.average_exam_percentage ?? '-'}% | Best ${st.best_exam_percentage ?? '-'}%`,
        st.correct_learning_attempts,
        st.wrong_learning_attempts,
        '-',
        formatDateTime(st.last_active_at),
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );

    for (const ex of detail.real_exams) {
      lines.push(
        [
          'Real Exam',
          ex.exam_title,
          ex.exam_status,
          ex.has_result ? `${ex.obtained_marks}/${ex.total_marks}` : `${ex.total_questions} Qs`,
          ex.percentage !== null ? `${ex.percentage}%` : '-',
          ex.correct_count ?? '-',
          ex.wrong_count ?? '-',
          ex.unanswered_count ?? '-',
          formatDateTime(ex.submitted_at || ex.start_time),
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    for (const ch of detail.chapter_progress) {
      lines.push(
        [
          'Chapter',
          `Ch ${ch.chapter_number} - ${ch.tamil_title}`,
          ch.learning_percent >= 100 ? 'Completed' : ch.completed_questions > 0 ? 'In Progress' : 'Not Started',
          `${ch.completed_questions}/${ch.total_questions} (${ch.learning_percent}%)`,
          ch.exam_accuracy_percent !== null ? `${ch.exam_accuracy_percent}%` : 'Not tested',
          ch.exam_correct,
          ch.exam_wrong,
          ch.exam_unanswered,
          '-',
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = (st.full_name || 'student').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `student-progress-${safeName}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!studentId) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Student Progress Report"
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-beige border border-sand-border rounded-3xl shadow-editorial-lg flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="bg-espresso text-ivory px-5 sm:px-7 py-4 sm:py-5 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            {detail ? (
              <div className="flex items-center gap-3.5 min-w-0">
                {detail.student.avatar_url ? (
                  <img
                    src={detail.student.avatar_url}
                    alt={detail.student.full_name}
                    className="w-11 h-11 rounded-full object-cover border border-champagne/50 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-champagne/25 border border-champagne/50 flex items-center justify-center font-display font-bold text-base text-champagne shrink-0">
                    {(detail.student.full_name || detail.student.email || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-ivory truncate">
                    {detail.student.full_name || 'Student'}
                  </h2>
                  <p className="text-xs text-[#E3D8CA] truncate">{detail.student.email}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#E7DCCB]/85 mt-1">
                    <span>Joined: {formatDateTime(detail.student.joined_at)}</span>
                    <span>•</span>
                    <span>
                      Last active: {formatRelativeActivity(detail.student.last_active_at)}
                      {detail.student.last_active_at ? ` (${formatDateTime(detail.student.last_active_at)})` : ''}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <h2 className="font-display text-lg font-bold text-ivory">Student Progress Report</h2>
                <p className="text-xs text-[#E3D8CA]">Loading detailed analytics...</p>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {detail && (
              <button
                type="button"
                onClick={handleExportStudentReport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-champagne text-espresso text-xs font-semibold hover:bg-champagne-hover transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Export CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 text-ivory hover:bg-white/20 transition-colors"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center py-20 gap-3 text-espresso">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-sm font-medium">Loading exams, learning sessions, and chapters...</span>
            </div>
          ) : error ? (
            <div className="p-5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-sm">
              {error}
            </div>
          ) : detail ? (
            <>
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="card-editorial p-4">
                  <div className="flex items-center justify-between text-xs text-espresso-secondary">
                    <span>Learning Mastery</span>
                    <BookOpen className="w-4 h-4 text-espresso" />
                  </div>
                  <div className="font-display text-2xl font-bold text-espresso mt-1 tabular-nums">
                    {detail.student.learning_percentage}%
                  </div>
                  <div className="text-xs text-espresso-secondary mt-0.5 tabular-nums">
                    {detail.student.completed_questions} / {detail.student.total_questions} Qs •{' '}
                    {detail.student.chapters_started}/{detail.student.total_chapters} Ch
                  </div>
                </div>

                <div className="card-editorial p-4">
                  <div className="flex items-center justify-between text-xs text-espresso-secondary">
                    <span>Practice Accuracy</span>
                    <Target className="w-4 h-4 text-emerald-700" />
                  </div>
                  <div className="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                    {detail.student.learning_accuracy_percentage !== null
                      ? `${detail.student.learning_accuracy_percentage}%`
                      : '-'}
                  </div>
                  <div className="text-xs text-espresso-secondary mt-0.5 tabular-nums">
                    {detail.student.total_learning_attempts} attempts ({detail.student.correct_learning_attempts}✓ /{' '}
                    {detail.student.wrong_learning_attempts}✗)
                    {detail.student.first_attempt_accuracy_percentage !== null &&
                      ` • 1st try ${detail.student.first_attempt_accuracy_percentage}%`}
                  </div>
                </div>

                <div className="card-editorial p-4">
                  <div className="flex items-center justify-between text-xs text-espresso-secondary">
                    <span>Exams Attended</span>
                    <ClipboardList className="w-4 h-4 text-espresso" />
                  </div>
                  <div className="font-display text-2xl font-bold text-espresso mt-1 tabular-nums">
                    {detail.student.exams_completed}{' '}
                    <span className="text-sm font-semibold text-espresso-secondary">
                      / {detail.student.exams_started} started
                    </span>
                  </div>
                  <div className="text-xs text-espresso-secondary mt-0.5 tabular-nums">
                    {detail.student.exams_in_progress > 0
                      ? `${detail.student.exams_in_progress} currently unfinished`
                      : detail.student.exams_expired > 0
                        ? `${detail.student.exams_expired} time-expired`
                        : 'All started exams submitted'}
                  </div>
                </div>

                <div className="card-editorial p-4">
                  <div className="flex items-center justify-between text-xs text-espresso-secondary">
                    <span>Real Exam Scores</span>
                    <Award className="w-4 h-4 text-amber-700" />
                  </div>
                  <div className="font-display text-2xl font-bold text-espresso mt-1 tabular-nums">
                    {detail.student.average_exam_percentage !== null
                      ? `${detail.student.average_exam_percentage}%`
                      : '-'}{' '}
                    <span className="text-xs font-medium text-espresso-secondary">avg</span>
                  </div>
                  <div className="text-xs text-espresso-secondary mt-0.5 tabular-nums">
                    Latest: {detail.student.latest_exam_percentage ?? '-'}% • Best:{' '}
                    {detail.student.best_exam_percentage ?? '-'}%
                  </div>
                </div>
              </div>

              {/* Tab Switcher */}
              <div className="flex flex-wrap gap-2 border-b border-sand-border pb-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('exams')}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    activeTab === 'exams'
                      ? 'bg-espresso text-ivory'
                      : 'bg-ivory border border-sand-border text-espresso hover:bg-sand-hover'
                  }`}
                >
                  Real Exams History ({detail.real_exams.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('learning')}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    activeTab === 'learning'
                      ? 'bg-espresso text-ivory'
                      : 'bg-ivory border border-sand-border text-espresso hover:bg-sand-hover'
                  }`}
                >
                  Learning Sessions & Categories ({detail.learning_sessions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('chapters')}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    activeTab === 'chapters'
                      ? 'bg-espresso text-ivory'
                      : 'bg-ivory border border-sand-border text-espresso hover:bg-sand-hover'
                  }`}
                >
                  Chapter-wise Mastery ({detail.chapter_progress.length})
                </button>
              </div>

              {/* TAB 1: REAL EXAMS HISTORY */}
              {activeTab === 'exams' && (
                <div className="card-editorial p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-espresso">
                        Real Exam Attendance & Score Log
                      </h3>
                      <p className="text-xs text-espresso-secondary">
                        Every examination attempt started, submitted, expired, or left in progress.
                      </p>
                    </div>
                  </div>

                  {detail.real_exams.length === 0 ? (
                    <div className="p-8 text-center text-sm text-espresso-secondary bg-ivory rounded-2xl border border-sand-border">
                      This student has not started any Real Exams yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-xs sm:text-sm">
                        <thead>
                          <tr className="bg-ivory border-b border-sand-border text-xs text-espresso-secondary">
                            <th className="py-2.5 px-3 text-left">Exam & Mode</th>
                            <th className="py-2.5 px-3 text-left">Started / Submitted</th>
                            <th className="py-2.5 px-3 text-center">Duration Used</th>
                            <th className="py-2.5 px-3 text-center">Status</th>
                            <th className="py-2.5 px-3 text-center">Marks & Breakdown</th>
                            <th className="py-2.5 px-3 text-center">Score %</th>
                            <th className="py-2.5 px-3 text-right">Paper</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-sand-border">
                          {detail.real_exams.map((ex) => {
                            const statusBadge = getExamStatusBadge(ex);
                            return (
                              <tr key={ex.exam_id} className="hover:bg-sand-hover/50">
                                <td className="py-3 px-3">
                                  <div className="font-semibold text-espresso">{ex.exam_title}</div>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-espresso-secondary">
                                    <span className="px-2 py-0.5 rounded-full bg-sand-selected text-espresso font-medium">
                                      {EXAM_MODE_LABELS[ex.exam_mode] || ex.exam_mode}
                                    </span>
                                    <span>{ex.total_questions} Qs</span>
                                    {ex.chapters_tested_count > 0 && (
                                      <span>• {ex.chapters_tested_count} Ch</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-xs text-espresso-secondary whitespace-nowrap">
                                  <div>Started: {formatDateTime(ex.start_time)}</div>
                                  {ex.submitted_at && (
                                    <div className="text-espresso font-medium mt-0.5">
                                      Done: {formatDateTime(ex.submitted_at)}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-center text-xs tabular-nums text-espresso">
                                  <div className="inline-flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-taupe" />
                                    {formatTimer(ex.time_taken_seconds)}
                                  </div>
                                  <div className="text-[11px] text-espresso-secondary">
                                    of {formatTimer(ex.duration_seconds)}
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <span
                                    className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadge.cls}`}
                                  >
                                    {statusBadge.label}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-center text-xs tabular-nums">
                                  {ex.has_result ? (
                                    <div>
                                      <div className="font-semibold text-espresso">
                                        {ex.obtained_marks} / {ex.total_marks}
                                      </div>
                                      <div className="text-[11px] text-espresso-secondary mt-0.5">
                                        <span className="text-emerald-700 font-semibold">{ex.correct_count}✓</span>{' '}
                                        · <span className="text-red-700 font-semibold">{ex.wrong_count}✗</span>{' '}
                                        · <span>{ex.unanswered_count}—</span>
                                      </div>
                                      {ex.pending_manual_marks > 0 && (
                                        <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                                          +{ex.pending_manual_marks} manual pending
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-espresso-secondary">Not submitted</span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-center tabular-nums">
                                  {ex.percentage !== null ? (
                                    <span
                                      className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-bold ${
                                        ex.percentage >= 70
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : ex.percentage >= 40
                                            ? 'bg-amber-100 text-amber-800'
                                            : 'bg-red-100 text-red-800'
                                      }`}
                                    >
                                      {ex.percentage}%
                                    </span>
                                  ) : (
                                    <span className="text-taupe">-</span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right">
                                  {ex.has_result ? (
                                    <Link
                                      to={`/exam/results/${ex.exam_id}`}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-ivory border border-sand-border text-xs font-semibold text-espresso hover:bg-sand-hover transition-colors"
                                    >
                                      View <ExternalLink className="w-3 h-3" />
                                    </Link>
                                  ) : (
                                    <span className="text-[11px] text-taupe">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: LEARNING SESSIONS & CATEGORIES */}
              {activeTab === 'learning' && (
                <div className="space-y-4">
                  <div className="card-editorial p-4 sm:p-5">
                    <h3 className="font-display text-base font-bold text-espresso mb-3">
                      Question Category Mastery
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {CATEGORY_CARDS.map((cat) => {
                        const stat = detail.student.category_progress[cat.key];
                        return (
                          <div key={cat.key} className="p-3.5 rounded-2xl bg-ivory border border-sand-border">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-espresso">{cat.label}</span>
                              <span className="text-[11px] text-espresso-secondary">{cat.marks}</span>
                            </div>
                            <div className="mt-2 flex items-baseline justify-between">
                              <span className="font-display text-lg font-bold text-espresso tabular-nums">
                                {stat.completed} / {stat.total}
                              </span>
                              <span className="text-xs font-bold text-espresso tabular-nums">
                                {stat.percentage}%
                              </span>
                            </div>
                            <div className="h-2 bg-sand-selected rounded-full overflow-hidden mt-2">
                              <div
                                className="h-full bg-espresso rounded-full transition-all"
                                style={{ width: `${Math.min(100, stat.percentage)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="card-editorial p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-espresso">
                        Learning Practice Sessions ({detail.student.learning_sessions_total})
                      </h3>
                      <div className="flex items-center gap-2 text-xs text-espresso-secondary">
                        <span>{detail.student.learning_sessions_completed} completed</span>
                        <span>•</span>
                        <span>{detail.student.learning_sessions_in_progress} in progress</span>
                        {detail.student.retry_queue_pending > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-red-700 font-semibold">
                              {detail.student.retry_queue_pending} in retry queue
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {detail.learning_sessions.length === 0 ? (
                      <div className="p-8 text-center text-sm text-espresso-secondary bg-ivory rounded-2xl border border-sand-border">
                        This student has not started any Learning Exam sessions yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {detail.learning_sessions.map((s) => (
                          <div
                            key={s.id}
                            className="p-3.5 rounded-2xl bg-ivory border border-sand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-espresso">
                                  {s.chapter_title}
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sand-selected text-espresso">
                                  {getLearningModeTag(s)}
                                </span>
                                {s.session_status === 'completed' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                    <CheckCircle2 className="w-3 h-3" /> Completed
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                                    In Progress
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-espresso-secondary mt-1">
                                {formatLearningProgressText(s)}
                                {s.retry_queue_count > 0 && (
                                  <span className="text-red-700 font-semibold">
                                    {' '}
                                    • Retry Queue: {s.retry_queue_count}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-left sm:text-right shrink-0 text-xs text-espresso-secondary tabular-nums">
                              <div className="font-semibold text-espresso">
                                {s.total_attempts} answer attempts
                              </div>
                              <div>Updated {formatRelativeActivity(s.updated_at)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: CHAPTER-WISE MASTERY */}
              {activeTab === 'chapters' && (
                <div className="card-editorial p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-espresso">
                        Chapter-wise Learning & Exam Accuracy (All 28 Chapters)
                      </h3>
                      <p className="text-xs text-espresso-secondary">
                        Compare practice completion with real-exam accuracy per chapter to identify weak topics.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'in_progress', label: 'In Progress' },
                        { id: 'completed', label: 'Completed' },
                        { id: 'not_started', label: 'Not Started' },
                        { id: 'weak_exam', label: 'Weak in Exams (<60%)' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setChapterFilter(f.id as ChapterFilter)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                            chapterFilter === f.id
                              ? 'bg-espresso text-ivory'
                              : 'bg-ivory border border-sand-border text-espresso-secondary hover:bg-sand-hover'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredChapters.length === 0 ? (
                    <div className="p-8 text-center text-sm text-espresso-secondary bg-ivory rounded-2xl border border-sand-border">
                      No chapters match this filter.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-xs sm:text-sm">
                        <thead>
                          <tr className="bg-ivory border-b border-sand-border text-xs text-espresso-secondary">
                            <th className="py-2.5 px-3 text-left">Chapter</th>
                            <th className="py-2.5 px-3 text-left w-56">Learning Mastery</th>
                            <th className="py-2.5 px-3 text-center">Real Exam Tested</th>
                            <th className="py-2.5 px-3 text-center">Exam Accuracy</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-sand-border">
                          {filteredChapters.map((ch) => (
                            <tr key={ch.chapter_id} className="hover:bg-sand-hover/50">
                              <td className="py-2.5 px-3">
                                <span className="font-semibold text-espresso">
                                  Ch. {ch.chapter_number}
                                </span>{' '}
                                <span className="text-espresso-secondary">– {ch.tamil_title}</span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center justify-between text-xs mb-1 tabular-nums">
                                  <span className="font-semibold text-espresso">
                                    {ch.completed_questions} / {ch.total_questions}
                                  </span>
                                  <span className="text-espresso-secondary">{ch.learning_percent}%</span>
                                </div>
                                <div className="h-1.5 bg-sand-selected rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-espresso rounded-full"
                                    style={{ width: `${Math.min(100, ch.learning_percent)}%` }}
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-center text-xs tabular-nums">
                                {ch.exam_questions_seen > 0 ? (
                                  <span>
                                    <span className="font-semibold text-espresso">
                                      {ch.exam_questions_seen} Qs
                                    </span>{' '}
                                    <span className="text-espresso-secondary">
                                      ({ch.exam_correct}✓ / {ch.exam_wrong}✗)
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-taupe">Not tested</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-center tabular-nums">
                                {ch.exam_accuracy_percent !== null ? (
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                      ch.exam_accuracy_percent >= 70
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : ch.exam_accuracy_percent >= 50
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-red-100 text-red-800'
                                    }`}
                                  >
                                    {ch.exam_accuracy_percent}%
                                  </span>
                                ) : (
                                  <span className="text-taupe">-</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
