import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { History, Loader2, Play, Eye } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { ExamHistoryItem } from '../types';
import { formatDateTime } from '../utils/format';

export const ExamHistoryPage: React.FC = () => {
  const [exams, setExams] = useState<ExamHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ exams: ExamHistoryItem[] }>('/api/exams/history')
      .then((res) => setExams(res.exams))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-navy-800">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading exam history...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2.5">
            <History className="w-7 h-7 text-navy-700" />
            Exam History
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            All your Real Examination attempts and permanently saved scorecards.
          </p>
        </div>
        <Link
          to="/exam/setup"
          className="px-4 py-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
        >
          + New Exam
        </Link>
      </div>

      {exams.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <p className="text-slate-600 text-sm">You have not taken any Real Exams yet.</p>
          <Link
            to="/exam/setup"
            className="inline-flex px-5 py-2.5 rounded-xl bg-navy-800 text-white text-sm font-semibold"
          >
            Start First Real Exam
          </Link>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <th className="py-3 px-4 text-left">Exam Title</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Questions</th>
                  <th className="py-3 px-4 text-center">Marks</th>
                  <th className="py-3 px-4 text-center">Score %</th>
                  <th className="py-3 px-4 text-left">Date</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {exams.map((ex) => (
                  <tr key={ex.exam_id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{ex.exam_title}</td>
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          ex.exam_status === 'in_progress'
                            ? 'bg-amber-100 text-amber-800'
                            : ex.exam_status === 'expired'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {ex.exam_status === 'in_progress'
                          ? 'In Progress'
                          : ex.exam_status === 'expired'
                            ? 'Expired'
                            : 'Submitted'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center tabular-nums">{ex.total_questions}</td>
                    <td className="py-3 px-4 text-center tabular-nums font-semibold">
                      {ex.obtained_marks !== null ? `${ex.obtained_marks} / ${ex.total_marks}` : '-'}
                    </td>
                    <td className="py-3 px-4 text-center tabular-nums font-bold text-navy-800">
                      {ex.percentage !== null ? `${ex.percentage}%` : '-'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">
                      {formatDateTime(ex.submitted_at || ex.start_time)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {ex.exam_status === 'in_progress' ? (
                        <Link
                          to={`/exam/take/${ex.exam_id}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-navy-800 text-white text-xs font-semibold"
                        >
                          <Play className="w-3 h-3" /> Resume
                        </Link>
                      ) : (
                        <Link
                          to={`/exam/results/${ex.exam_id}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-navy-50 text-navy-800 hover:bg-navy-100 text-xs font-semibold"
                        >
                          <Eye className="w-3 h-3" /> View Result
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
