import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Database, FileSearch, Loader2, ShieldCheck, Users, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../services/api';

interface AdminOverview {
  total_chapters: number;
  total_questions: number;
  verified_questions: number;
  unverified_questions: number;
  published_questions: number;
  flagged_for_review: number;
  total_students: number;
  total_exams: number;
  exams_pending_manual_grading: number;
}

interface StudentProgress {
  id: string;
  full_name: string;
  email: string;
  completed_questions: number;
  total_questions: number;
  learning_percentage: number;
  exams_taken: number;
  latest_exam_percentage: number | null;
}

export const AdminDashboardPage: React.FC = () => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [students, setStudents] = useState<StudentProgress[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest<AdminOverview>('/api/admin/overview'),
      apiRequest<{ students: StudentProgress[] }>('/api/admin/students'),
    ])
      .then(([ov, st]) => {
        setOverview(ov);
        setStudents(st.students);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading || !overview) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-navy-800">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading admin dashboard...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2.5">
            <ShieldCheck className="w-7 h-7 text-navy-700" />
            Admin Dashboard
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Question bank verification, PDF extraction audit, and student progress monitoring.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/extraction"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
          >
            <FileSearch className="w-4 h-4" /> PDF Verification ({overview.flagged_for_review})
          </Link>
          <Link
            to="/admin/questions"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
          >
            <Database className="w-4 h-4" /> Question Bank Management
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStat label="Total Chapters" value={overview.total_chapters} />
        <AdminStat label="Total Questions" value={overview.total_questions} />
        <AdminStat label="Verified Questions" value={overview.verified_questions} tone="text-emerald-700" />
        <AdminStat label="Flagged for Review" value={overview.flagged_for_review} tone="text-amber-700" />
        <AdminStat label="Published Questions" value={overview.published_questions} />
        <AdminStat label="Registered Students" value={overview.total_students} />
        <AdminStat label="Total Exams" value={overview.total_exams} />
        <AdminStat label="Pending Manual Grading" value={overview.exams_pending_manual_grading} tone="text-red-700" />
      </div>

      {overview.unverified_questions > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2.5 text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>
              <strong>{overview.unverified_questions}</strong> question(s) are not yet verified and are excluded from Real Exams.
            </span>
          </div>
          <Link to="/admin/extraction" className="text-xs font-bold text-amber-900 underline shrink-0">
            Review Now →
          </Link>
        </div>
      )}

      {/* Students Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6">
        <h2 className="text-lg font-bold text-navy-900 mb-4 flex items-center gap-2">
          <Users className="w-5 h-5 text-navy-700" /> Students Progress
        </h2>
        {students.length === 0 ? (
          <p className="text-sm text-slate-500">No students have signed in yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <th className="py-2.5 px-3 text-left">Student</th>
                  <th className="py-2.5 px-3 text-left">Email</th>
                  <th className="py-2.5 px-3 text-center">Learning Progress</th>
                  <th className="py-2.5 px-3 text-center">Exams Taken</th>
                  <th className="py-2.5 px-3 text-center">Latest Exam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{s.full_name}</td>
                    <td className="py-2.5 px-3 text-slate-600">{s.email}</td>
                    <td className="py-2.5 px-3 text-center tabular-nums">
                      {s.completed_questions} / {s.total_questions} ({s.learning_percentage}%)
                    </td>
                    <td className="py-2.5 px-3 text-center tabular-nums">{s.exams_taken}</td>
                    <td className="py-2.5 px-3 text-center font-bold text-navy-800 tabular-nums">
                      {s.latest_exam_percentage !== null ? `${s.latest_exam_percentage}%` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const AdminStat: React.FC<{ label: string; value: number; tone?: string }> = ({
  label,
  value,
  tone = 'text-navy-900',
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-5">
    <div className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
    <div className="text-xs text-slate-600 mt-1">{label}</div>
  </div>
);
