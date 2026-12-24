import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock, Loader2, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { ExamSessionState } from '../types';

export const RealExamInstructionsPage: React.FC = () => {
  const navigate = useNavigate();
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const raw = sessionStorage.getItem('pending_real_exam_config');
  const config = raw
    ? JSON.parse(raw)
    : { exam_mode: '100_q', chapter_ids: [], include_descriptive: false, duration_minutes: 90 };

  const startExam = async () => {
    setError(null);
    setStarting(true);
    try {
      const exam = await apiRequest<ExamSessionState>('/api/exams/start', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      sessionStorage.removeItem('pending_real_exam_config');
      navigate(`/exam/take/${exam.id}`, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setStarting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-10 shadow-sm space-y-6">
        <div className="border-b border-slate-100 pb-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-navy-50 text-navy-800 text-xs font-semibold mb-2">
            <ShieldCheck className="w-3.5 h-3.5" /> Examination Guidelines
          </span>
          <h1 className="text-2xl font-bold text-navy-900">
            Real Examination – Instructions
          </h1>
        </div>

        <ul className="space-y-3 text-sm text-slate-700">
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-1" />
            <span>
              All questions are randomly selected on the backend with balanced chapter distribution and no duplicates.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-1" />
            <span>
              Duration: <strong>{config.duration_minutes} minutes</strong>. Time is enforced by server-side timestamps; closing the browser does not pause the exam clock.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-navy-700 shrink-0 mt-1" />
            <span>
              Correct answers, hints, explanations, and Learning Exam material are strictly disabled during the examination.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-navy-700 shrink-0 mt-1" />
            <span>
              Every answer selection and navigation change is immediately auto-saved to Supabase and backed up locally for offline resilience.
            </span>
          </li>
        </ul>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2">
          <div className="p-2.5 rounded-lg bg-slate-100 text-slate-700 text-center font-medium">
            Not Visited
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-100 text-emerald-800 text-center font-medium">
            Answered
          </div>
          <div className="p-2.5 rounded-lg bg-red-100 text-red-800 text-center font-medium">
            Not Answered
          </div>
          <div className="p-2.5 rounded-lg bg-amber-100 text-amber-800 text-center font-medium">
            Marked for Review
          </div>
        </div>

        <label className="flex items-start gap-3 p-4 rounded-xl bg-navy-50 border border-navy-200 cursor-pointer text-sm">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="w-4 h-4 mt-1 accent-navy-800"
          />
          <span className="text-navy-900 font-medium">
            I have read and understood all examination instructions and am ready to begin.
          </span>
        </label>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          <button
            disabled={!agreed || starting}
            onClick={startExam}
            className="flex-1 min-w-0 sm:min-w-[200px] px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {starting && <Loader2 className="w-4 h-4 animate-spin" />}
            Begin Examination
          </button>
          <Link
            to="/exam/setup"
            className="px-5 py-3.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium text-center"
          >
            Back
          </Link>
        </div>
      </div>
    </div>
  );
};
