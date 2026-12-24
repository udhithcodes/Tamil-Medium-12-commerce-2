import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileSearch, Loader2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { AdminQuestion } from '../types';
import { RichAnswerText } from '../components/RichAnswerText';

interface ExtractionReport {
  source_document: string;
  total_pages: number;
  content_pages_covered: string;
  total_chapters: number;
  total_questions: number;
  verified_questions: number;
  unverified_questions: number;
  flagged_for_review: number;
  verified_mcqs_available_for_real_exam: number;
  breakdown_by_type: Record<string, number>;
  notes: string[];
}

export const AdminExtractionPage: React.FC = () => {
  const [report, setReport] = useState<ExtractionReport | null>(null);
  const [flagged, setFlagged] = useState<AdminQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [mcqKeys, setMcqKeys] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    try {
      const [rep, qRes] = await Promise.all([
        apiRequest<ExtractionReport>('/api/admin/extraction-report'),
        apiRequest<{ questions: AdminQuestion[] }>('/api/admin/questions?needs_review=true&page_size=100'),
      ]);
      setReport(rep);
      setFlagged(qRes.questions);
      const map: Record<string, string> = {};
      qRes.questions.forEach((q) => {
        if (q.correct_answer) map[q.id] = q.correct_answer;
      });
      setMcqKeys(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleVerify = async (q: AdminQuestion) => {
    setSavingId(q.id);
    try {
      await apiRequest(`/api/admin/questions/${q.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          is_verified: true,
          is_published: true,
          needs_review: false,
          correct_answer: q.question_type === 'mcq' ? mcqKeys[q.id] || q.correct_answer : null,
        }),
      });
      await load();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSavingId(null);
    }
  };

  if (loading || !report) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-navy-800">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading PDF extraction report...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2.5">
          <FileSearch className="w-7 h-7 text-navy-700" />
          PDF Question Extraction & Verification
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">{report.source_document}</p>
      </div>

      {/* Completeness Report Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <h2 className="text-base font-bold text-navy-900">PDF Extraction Completeness Report</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
          <Mini label="Total Pages" value={`${report.total_pages}`} />
          <Mini label="Chapters" value={`${report.total_chapters}`} />
          <Mini label="Total Questions" value={`${report.total_questions}`} />
          <Mini label="Verified" value={`${report.verified_questions}`} />
          <Mini label="MCQs (Real Exam)" value={`${report.verified_mcqs_available_for_real_exam}`} />
        </div>
        <div className="bg-slate-50 rounded-xl p-4 text-xs text-slate-700 space-y-1">
          {report.notes.map((n, i) => (
            <p key={i}>• {n}</p>
          ))}
        </div>
      </div>

      {/* Flagged questions queue */}
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-navy-900 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-600" />
          Questions Flagged for Admin Review ({flagged.length})
        </h2>

        {flagged.length === 0 ? (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl p-6 flex items-center gap-2 font-semibold text-sm">
            <CheckCircle2 className="w-5 h-5" />
            All questions have been verified!
          </div>
        ) : (
          flagged.map((q) => (
            <div key={q.id} className="bg-white rounded-2xl border-2 border-amber-200 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-navy-900 text-white font-bold">
                    Chapter {q.chapter_number}
                  </span>
                  <span className="font-semibold text-slate-700">
                    {q.question_type} #{q.question_number}
                  </span>
                  <span className="text-slate-500">PDF Page {q.source_page}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    q.is_verified ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                  }`}
                >
                  {q.is_verified ? 'Verified' : 'Unverified'}
                </span>
              </div>

              {q.review_note && (
                <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-xl">
                  <strong>Review Note:</strong> {q.review_note}
                </div>
              )}

              <p className="font-bold text-slate-900">{q.question_text}</p>

              {q.question_type === 'mcq' && q.options && (
                <div className="space-y-2">
                  <div className="grid sm:grid-cols-2 gap-2 text-xs">
                    {q.options.map((o) => (
                      <div key={o.key} className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                        <strong>{o.key}).</strong> {o.text}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold">Set Correct Answer:</span>
                    <select
                      value={mcqKeys[q.id] || ''}
                      onChange={(e) => setMcqKeys((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="">— Select Option —</option>
                      {q.options.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.key}). {o.text}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {q.answer_text && (
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <RichAnswerText text={q.answer_text} className="text-xs" />
                </div>
              )}

              <button
                disabled={savingId === q.id || (q.question_type === 'mcq' && !(mcqKeys[q.id] || q.correct_answer))}
                onClick={() => handleVerify(q)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingId === q.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Verify & Publish
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

const Mini: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
    <div className="text-xl font-bold text-navy-900 tabular-nums">{value}</div>
    <div className="text-[11px] text-slate-600">{label}</div>
  </div>
);
