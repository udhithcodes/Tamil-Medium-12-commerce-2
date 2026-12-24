import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, CheckSquare, Loader2, Play, RotateCcw, Search, Square } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { ChapterSummary } from '../types';

export const ChaptersPage: React.FC = () => {
  const navigate = useNavigate();
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    apiRequest<{ chapters: ChapterSummary[] }>('/api/chapters')
      .then((res) => setChapters(res.chapters))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const startPractice = async (ids: string[], mode: 'standard' | 'incorrect_only' = 'standard') => {
    setStarting(true);
    try {
      const session = await apiRequest<{ id: string }>('/api/learning/start', {
        method: 'POST',
        body: JSON.stringify({
          chapter_ids: ids,
          question_types: ['mcq', 'very_short', 'short', 'long'],
          mode,
        }),
      });
      navigate(`/learning/session/${session.id}`);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const filtered = chapters.filter(
    (ch) =>
      ch.tamil_title.toLowerCase().includes(search.toLowerCase()) ||
      String(ch.chapter_number).includes(search)
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-navy-800 gap-3">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading chapters...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Chapter Selection</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            All {chapters.length} chapters extracted from the study material PDF. Practice an individual chapter or select multiple chapters.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={starting}
            onClick={() => startPractice([], 'standard')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
          >
            <BookOpen className="w-4 h-4" /> Full Syllabus (All 28)
          </button>
          <button
            disabled={starting}
            onClick={() => startPractice(selected, 'incorrect_only')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold"
          >
            <RotateCcw className="w-4 h-4" /> Incorrect Questions Only
          </button>
        </div>
      </div>

      {/* Search & Multi-select Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by chapter number or Tamil title..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
          />
        </div>
        {selected.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-navy-800">
              {selected.length} chapter(s) selected
            </span>
            <button
              disabled={starting}
              onClick={() => startPractice(selected)}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" /> Start Selected
            </button>
            <button
              onClick={() => setSelected([])}
              className="px-3 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Chapter Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((ch) => {
          const isSelected = selected.includes(ch.id);
          return (
            <div
              key={ch.id}
              className={`bg-white rounded-2xl border-2 p-5 transition-all flex flex-col justify-between ${
                isSelected ? 'border-navy-600 shadow-md' : 'border-slate-200 hover:border-navy-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-bold">
                    Chapter {ch.chapter_number}
                  </span>
                  <button
                    onClick={() => toggle(ch.id)}
                    className="text-navy-700 hover:text-navy-900"
                    title="Select chapter"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-5 h-5 text-navy-700" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400" />
                    )}
                  </button>
                </div>

                <h3 className="font-bold text-slate-900 text-base leading-snug mb-2">
                  {ch.tamil_title}
                </h3>
                <div className="text-[11px] text-slate-500 mb-3">
                  Pages: {ch.source_pages || '-'} • Total: {ch.verified_total_questions ?? ch.total_questions} questions
                </div>

                <div className="grid grid-cols-4 gap-1.5 text-center text-[11px] mb-4">
                  <div className="bg-slate-50 rounded-lg py-1.5">
                    <div className="font-bold text-navy-800">{ch.verified_breakdown?.mcq ?? ch.breakdown.mcq}</div>
                    <div className="text-slate-500">MCQ</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg py-1.5">
                    <div className="font-bold text-navy-800">{ch.verified_breakdown?.very_short ?? ch.breakdown.very_short}</div>
                    <div className="text-slate-500">2M</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg py-1.5">
                    <div className="font-bold text-navy-800">{ch.verified_breakdown?.short ?? ch.breakdown.short}</div>
                    <div className="text-slate-500">3M</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg py-1.5">
                    <div className="font-bold text-navy-800">{ch.verified_breakdown?.long ?? ch.breakdown.long}</div>
                    <div className="text-slate-500">5M</div>
                  </div>
                </div>

                <div className="mb-4">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">
                      Completed: <strong>{ch.completed_questions}</strong> | Remaining: <strong>{ch.remaining_questions}</strong>
                    </span>
                    <span className="font-bold text-navy-800 tabular-nums">{ch.progress_percent}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        ch.progress_percent >= 100 ? 'bg-emerald-500' : 'bg-navy-600'
                      }`}
                      style={{ width: `${Math.min(100, ch.progress_percent)}%` }}
                    />
                  </div>
                </div>
              </div>

              <button
                onClick={() => navigate(`/learning/setup?chapter=${ch.id}`)}
                className="w-full py-2.5 rounded-xl bg-navy-50 hover:bg-navy-800 hover:text-white text-navy-800 text-xs font-semibold transition-colors"
              >
                Practice This Chapter →
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
