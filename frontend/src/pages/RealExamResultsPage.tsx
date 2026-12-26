import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, CheckCircle2, Clock, Loader2, Sparkles, XCircle, BookOpen } from 'lucide-react';
import { CelebrationEffects } from '../components/CelebrationEffects';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import { RichAnswerText } from '../components/RichAnswerText';
import type { ExamResultDetail } from '../types';
import { formatDateTime, QUESTION_TYPE_LABELS } from '../utils/format';

export const RealExamResultsPage: React.FC = () => {
  const { examId } = useParams<{ examId: string }>();
  const { user } = useAuth();
  const [data, setData] = useState<ExamResultDetail | null>(null);
  const [filter, setFilter] = useState<'all' | 'wrong' | 'correct' | 'manual_review'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!examId) return;
    apiRequest<ExamResultDetail>(`/api/exams/${examId}/result`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [examId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-espresso">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Calculating examination results...</span>
      </div>
    );
  }

  if (!data) {
    return <div className="text-red-600 p-6">Exam result not found.</div>;
  }

  const filteredReview = data.questions_review.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'correct') return item.evaluation_status === 'auto_correct';
    if (filter === 'wrong') return item.evaluation_status === 'auto_wrong';
    if (filter === 'manual_review') return item.evaluation_status === 'manual_review';
    return true;
  });

  const showExamGreeting = data.exam_status === 'submitted' && data.percentage >= 50;
  const firstName = (user?.full_name || 'Student').trim().split(/\s+/)[0];

  return (
    <div className="space-y-6">
      {showExamGreeting && <CelebrationEffects triggerKey={data.exam_id} intensity="medium" />}

      {/* Header Banner */}
      <div className="bg-espresso text-ivory rounded-3xl p-5 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6 shadow-editorial-lg animate-celebration-pop">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne/20 border border-champagne/40 text-xs font-semibold text-ivory">
              <Award className="w-3.5 h-3.5 text-champagne" />
              {data.exam_status === 'expired' ? 'Auto-Submitted (Time Expired)' : 'Examination Results'}
            </span>
            {showExamGreeting && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-xs font-bold">
                <Sparkles className="w-3 h-3" /> வாழ்த்துக்கள், {firstName}!
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl font-bold text-ivory">{data.exam_title}</h1>
          <p className="text-[#E3D8CA] text-xs mt-1">Submitted: {formatDateTime(data.submitted_at)}</p>
        </div>
        <div className="bg-white/10 border border-white/15 rounded-2xl px-6 py-4 text-center shrink-0">
          <div className="font-display text-3xl font-bold tabular-nums text-champagne">{data.percentage}%</div>
          <div className="text-xs text-[#E7DCCB] mt-0.5">
            {data.obtained_marks} / {data.total_marks} Marks
          </div>
          {data.pending_manual_marks > 0 && (
            <div className="text-[11px] text-amber-300 mt-1">
              +{data.pending_manual_marks} marks pending manual evaluation
            </div>
          )}
        </div>
      </div>

      {/* Breakdown Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <SummaryCard label="Correct Answers" value={data.correct_count} tone="text-emerald-700" border="border-emerald-200" />
        <SummaryCard label="Wrong Answers" value={data.wrong_count} tone="text-red-700" border="border-red-200" />
        <SummaryCard label="Unanswered" value={data.unanswered_count} tone="text-slate-700" border="border-slate-200" />
        <SummaryCard label="Manual Review" value={data.manual_review_count} tone="text-amber-700" border="border-amber-200" />
      </div>

      {/* Chapter-wise Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6">
        <h2 className="font-display text-lg font-bold text-espresso mb-4">Chapter-wise Performance</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-700 text-xs border-b border-slate-200">
                <th className="py-2.5 px-3 text-left">Chapter</th>
                <th className="py-2.5 px-3 text-center">Questions</th>
                <th className="py-2.5 px-3 text-center text-emerald-700">Correct</th>
                <th className="py-2.5 px-3 text-center text-red-700">Wrong</th>
                <th className="py-2.5 px-3 text-center">Unanswered</th>
                <th className="py-2.5 px-3 text-right">Marks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.chapter_breakdown.map((cb) => (
                <tr key={cb.chapter_id}>
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    Chapter {cb.chapter_number} – {cb.tamil_title}
                  </td>
                  <td className="py-2.5 px-3 text-center tabular-nums">{cb.total_questions}</td>
                  <td className="py-2.5 px-3 text-center font-semibold text-emerald-700 tabular-nums">{cb.correct}</td>
                  <td className="py-2.5 px-3 text-center font-semibold text-red-700 tabular-nums">{cb.wrong}</td>
                  <td className="py-2.5 px-3 text-center tabular-nums">{cb.unanswered}</td>
                  <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                    {cb.obtained_marks} / {cb.total_marks}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Question-wise Review */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-espresso">Question-wise Review</h2>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'wrong', label: 'Wrong' },
              { id: 'correct', label: 'Correct' },
              { id: 'manual_review', label: 'Manual Review' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id as typeof filter)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${filter === f.id ? 'bg-espresso text-ivory' : 'bg-ivory border border-sand-border text-espresso-secondary hover:bg-sand-hover'
                  }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredReview.map((item) => {
          const isCorrect = item.evaluation_status === 'auto_correct';
          const isWrong = item.evaluation_status === 'auto_wrong';
          const isManual = item.evaluation_status === 'manual_review';
          return (
            <div
              key={item.question_id}
              className={`bg-white rounded-2xl border-2 p-5 space-y-3 ${isCorrect
                ? 'border-emerald-200'
                : isWrong
                  ? 'border-red-200'
                  : isManual
                    ? 'border-amber-200'
                    : 'border-slate-200'
                }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-espresso text-ivory font-bold">
                    #{item.question_order + 1}
                  </span>
                  <span className="font-semibold text-espresso">Chapter {item.chapter_number}</span>
                  <span className="text-slate-500">{QUESTION_TYPE_LABELS[item.question_type].ta}</span>
                  {item.source_page && (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <BookOpen className="w-3 h-3" /> Page {item.source_page}
                    </span>
                  )}
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${isCorrect
                    ? 'bg-emerald-100 text-emerald-800'
                    : isWrong
                      ? 'bg-red-100 text-red-800'
                      : isManual
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                >
                  {isCorrect && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {isWrong && <XCircle className="w-3.5 h-3.5" />}
                  {isManual && <Clock className="w-3.5 h-3.5" />}
                  {isManual ? 'Manual Review' : `${item.marks_awarded ?? 0} / ${item.marks} Marks`}
                </span>
              </div>

              <p className="font-bold text-slate-900 break-words">{item.question_text}</p>

              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1">Your Answer:</div>
                  <div className="text-slate-900 whitespace-pre-wrap break-words">
                    {item.selected_answer || '— Not Answered —'}
                  </div>
                </div>
                {item.correct_answer && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 min-w-0">
                    <div className="text-[11px] font-semibold text-emerald-700 mb-1">Correct Answer:</div>
                    <div className="text-emerald-950 font-semibold break-words">
                      {item.answer_text || item.correct_answer}
                    </div>
                  </div>
                )}
              </div>

              {item.question_type !== 'mcq' && item.answer_text && (
                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200">
                  <div className="text-xs font-bold text-emerald-800 mb-1">Source Study Material Answer:</div>
                  <RichAnswerText text={item.answer_text} className="text-sm" />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3 justify-center pt-2">
        <Link to="/exam/setup" className="px-6 py-3 text-sm font-semibold btn-primary">
          Take Another Exam
        </Link>
        <Link to="/history" className="px-6 py-3 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold">
          Exam History
        </Link>
        <Link to="/dashboard" className="px-6 py-3 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold">
          Dashboard
        </Link>
      </div>
    </div>
  );
};

const SummaryCard: React.FC<{ label: string; value: number; tone: string; border: string }> = ({
  label,
  value,
  tone,
  border,
}) => (
  <div className={`bg-white rounded-2xl border ${border} p-5 text-center`}>
    <div className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
    <div className="text-xs text-slate-600 mt-1">{label}</div>
  </div>
);
