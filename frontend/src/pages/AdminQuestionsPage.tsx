import React, { useCallback, useEffect, useState } from 'react';
import { Database, Edit2, Loader2, Plus, Search, Trash2, CheckCircle2, X } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { AdminQuestion, ChapterSummary, QuestionType } from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/format';

export const AdminQuestionsPage: React.FC = () => {
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [chapterFilter, setChapterFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<AdminQuestion> | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest<{ chapters: ChapterSummary[] }>('/api/chapters').then((r) => setChapters(r.chapters));
  }, []);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), page_size: '20' });
    if (chapterFilter) params.set('chapter_id', chapterFilter);
    if (typeFilter) params.set('question_type', typeFilter);
    if (search.trim()) params.set('search', search.trim());
    try {
      const res = await apiRequest<{ total: number; questions: AdminQuestion[] }>(
        `/api/admin/questions?${params.toString()}`
      );
      setQuestions(res.questions);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  }, [page, chapterFilter, typeFilter, search]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      if (editing.id) {
        await apiRequest(`/api/admin/questions/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            question_text: editing.question_text,
            answer_text: editing.answer_text,
            correct_answer: editing.correct_answer,
            marks: editing.marks,
            is_verified: editing.is_verified,
            is_published: editing.is_published,
            needs_review: editing.needs_review,
          }),
        });
      } else {
        await apiRequest('/api/admin/questions', {
          method: 'POST',
          body: JSON.stringify({
            chapter_id: editing.chapter_id || chapters[0]?.id,
            question_number: editing.question_number || '1',
            question_type: editing.question_type || 'very_short',
            marks: editing.marks || 2,
            question_text: editing.question_text || '',
            answer_text: editing.answer_text || '',
            correct_answer: editing.correct_answer || null,
            source_page: editing.source_page || null,
            is_verified: Boolean(editing.is_verified),
            is_published: editing.is_published !== false,
          }),
        });
      }
      setEditing(null);
      loadQuestions();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Are you sure you want to permanently delete this question?')) return;
    await apiRequest(`/api/admin/questions/${id}`, { method: 'DELETE' });
    loadQuestions();
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2.5">
            <Database className="w-7 h-7 text-navy-700" />
            Question Bank Management ({total})
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Add, edit, verify, publish/unpublish, and manage marks for extracted questions.
          </p>
        </div>
        <button
          onClick={() =>
            setEditing({
              chapter_id: chapters[0]?.id || '',
              question_number: '',
              question_type: 'very_short',
              marks: 2,
              question_text: '',
              answer_text: '',
              is_verified: true,
              is_published: true,
            })
          }
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
        >
          <Plus className="w-4 h-4" /> Add Question
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search question or answer text..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm"
          />
        </div>
        <select
          value={chapterFilter}
          onChange={(e) => {
            setPage(1);
            setChapterFilter(e.target.value);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="">All Chapters</option>
          {chapters.map((ch) => (
            <option key={ch.id} value={ch.id}>
              Chapter {ch.chapter_number} – {ch.tamil_title}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => {
            setPage(1);
            setTypeFilter(e.target.value);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="">All Question Types</option>
          <option value="mcq">MCQ (1 Mark)</option>
          <option value="very_short">Very Short (2 Marks)</option>
          <option value="short">Short Answer (3 Marks)</option>
          <option value="long">Long Answer (5 Marks)</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-navy-800">
            <Loader2 className="w-5 h-5 animate-spin" /> Loading...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <th className="py-2.5 px-3 text-left">Chapter / #</th>
                  <th className="py-2.5 px-3 text-left">Question (PDF)</th>
                  <th className="py-2.5 px-3 text-center">Type / Marks</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {questions.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                      <div className="font-bold text-navy-900">Ch {q.chapter_number}</div>
                      <div className="text-slate-500">
                        #{q.question_number} • p.{q.source_page ?? '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 max-w-md">
                      <div className="line-clamp-2 text-slate-900">{q.question_text}</div>
                    </td>
                    <td className="py-2.5 px-3 text-center text-xs whitespace-nowrap">
                      <div>{QUESTION_TYPE_LABELS[q.question_type].en}</div>
                      <div className="font-semibold text-amber-700">{q.marks} M</div>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          q.is_verified ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {q.is_verified && <CheckCircle2 className="w-3 h-3" />}
                        {q.is_verified ? 'Verified' : 'Pending'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        onClick={() => setEditing(q)}
                        className="p-1.5 rounded-lg hover:bg-navy-50 text-navy-700 mr-1"
                        title="Edit"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(q.id)}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-navy-900">
                {editing.id ? 'Edit Question' : 'Add New Question'}
              </h2>
              <button onClick={() => setEditing(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {!editing.id && (
              <div className="grid sm:grid-cols-3 gap-3 text-sm">
                <select
                  value={editing.chapter_id || ''}
                  onChange={(e) => setEditing({ ...editing, chapter_id: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      Chapter {c.chapter_number}
                    </option>
                  ))}
                </select>
                <select
                  value={editing.question_type || 'very_short'}
                  onChange={(e) =>
                    setEditing({ ...editing, question_type: e.target.value as QuestionType })
                  }
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="mcq">MCQ</option>
                  <option value="very_short">Very Short</option>
                  <option value="short">Short Answer</option>
                  <option value="long">Long Answer</option>
                </select>
                <input
                  type="text"
                  placeholder="Question #"
                  value={editing.question_number || ''}
                  onChange={(e) => setEditing({ ...editing, question_number: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Marks</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={editing.marks || 1}
                  onChange={(e) => setEditing({ ...editing, marks: Number(e.target.value) })}
                  className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300"
                />
              </label>
              {editing.question_type === 'mcq' && (
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Correct Answer Key (அ/ஆ/இ/ஈ)</span>
                  <input
                    type="text"
                    value={editing.correct_answer || ''}
                    onChange={(e) => setEditing({ ...editing, correct_answer: e.target.value })}
                    className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300"
                  />
                </label>
              )}
            </div>

            <label className="block text-sm">
              <span className="text-xs font-semibold text-slate-600">Question Text (Tamil PDF)</span>
              <textarea
                rows={3}
                value={editing.question_text || ''}
                onChange={(e) => setEditing({ ...editing, question_text: e.target.value })}
                className="w-full mt-1 p-3 rounded-xl border border-slate-300"
              />
            </label>

            <label className="block text-sm">
              <span className="text-xs font-semibold text-slate-600">Source Answer</span>
              <textarea
                rows={5}
                value={editing.answer_text || ''}
                onChange={(e) => setEditing({ ...editing, answer_text: e.target.value })}
                className="w-full mt-1 p-3 rounded-xl border border-slate-300"
              />
            </label>

            <div className="flex flex-wrap gap-5 text-xs font-medium">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.is_verified)}
                  onChange={(e) => setEditing({ ...editing, is_verified: e.target.checked })}
                  className="accent-navy-800"
                />
                Verified
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.is_published !== false}
                  onChange={(e) => setEditing({ ...editing, is_published: e.target.checked })}
                  className="accent-navy-800"
                />
                Published
              </label>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                disabled={saving}
                onClick={handleSave}
                className="flex-1 py-3 rounded-xl bg-navy-800 hover:bg-navy-700 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Question
              </button>
              <button
                onClick={() => setEditing(null)}
                className="px-5 py-3 rounded-xl border border-slate-300 text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
