import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, GraduationCap, Loader2, Play, RotateCcw } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { ChapterSummary, LearningSessionState, QuestionType } from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/format';

export const LearningSetupPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialChapter = searchParams.get('chapter') || '';

  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [unfinished, setUnfinished] = useState<LearningSessionState[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<string>(initialChapter);
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>([]);
  const [mode, setMode] = useState<'standard' | 'incorrect_only'>('standard');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ chapters: ChapterSummary[] }>('/api/chapters'),
      apiRequest<{ sessions: LearningSessionState[] }>('/api/learning/resume'),
    ])
      .then(([chRes, resRes]) => {
        setChapters(chRes.chapters);
        setUnfinished(resRes.sessions);
      })
      .finally(() => setLoading(false));
  }, []);

  const toggleType = (qt: QuestionType) => {
    setSelectedTypes((prev) =>
      prev.includes(qt) ? prev.filter((x) => x !== qt) : [...prev, qt]
    );
  };

  const applyQuickFilter = (preset: 'all' | 'mcq' | 'short' | 'long') => {
    if (preset === 'all') setSelectedTypes(['mcq', 'very_short', 'short', 'long']);
    if (preset === 'mcq') setSelectedTypes(['mcq']);
    if (preset === 'short') setSelectedTypes(['very_short', 'short']);
    if (preset === 'long') setSelectedTypes(['long']);
  };

  const handleStart = async (restart = false) => {
    if (selectedTypes.length === 0) {
      setError('Please select at least one question category.');
      return;
    }
    setError(null);
    setStarting(true);
    try {
      const session = await apiRequest<LearningSessionState>('/api/learning/start', {
        method: 'POST',
        body: JSON.stringify({
          chapter_id: selectedChapter || null,
          chapter_ids: selectedChapter ? [selectedChapter] : [],
          question_types: selectedTypes,
          mode,
          restart,
        }),
      });
      navigate(`/learning/session/${session.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-navy-800 gap-3">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Loading...</span>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2.5">
          <GraduationCap className="w-7 h-7 text-navy-700" />
          Learning Exam Setup
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          <strong>1-Mark MCQs</strong> use Round-by-Round Mastery (finish all MCQs in Round 1, then repeat only incorrect ones in Round 2, 3… until 100%). <strong>2M / 3M / 5M</strong> use the 5-Question Batch Retry System.
        </p>
      </div>

      {/* Unfinished sessions resume card */}
      {unfinished.length > 0 && (
        <div className="bg-navy-50 border border-navy-200 rounded-2xl p-5 space-y-3">
          <div className="font-bold text-navy-900 text-sm">
            Continue from where you stopped
          </div>
          <div className="space-y-2">
            {unfinished.map((s) => (
              <div
                key={s.id}
                className="bg-white rounded-xl border border-navy-100 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900">{s.chapter_title}</div>
                  <div className="text-xs text-slate-500">
                    {s.learning_flow === 'mcq_rounds' ? (
                      <>
                        Round {s.round_number || s.current_batch} (
                        {s.round_answered_count ?? 0}/{s.round_total_questions ?? s.total_questions}) • Mastered:{' '}
                        {s.completed_count}/{s.total_questions} ({s.progress_percent}%)
                        {(s.round_wrong_count ?? 0) > 0 && (
                          <span className="ml-2 text-red-600 font-semibold">
                            • To Repeat: {s.round_wrong_count}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        Batch {s.current_batch}/{s.total_batches} • Completed: {s.completed_count}/
                        {s.total_questions} ({s.progress_percent}%)
                        {s.retry_queue.length > 0 && (
                          <span className="ml-2 text-red-600 font-semibold">
                            • Retry Queue: {s.retry_queue.length}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => navigate(`/learning/session/${s.id}`)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
                >
                  Continue <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Setup Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 space-y-6 shadow-sm">
        {/* Chapter select */}
        <div>
          <label className="block text-sm font-bold text-navy-900 mb-2">
            1. Select Chapter
          </label>
          {(() => {
            const totalVerified = chapters.reduce(
              (acc, c) => acc + (c.verified_total_questions ?? c.total_questions),
              0
            );
            return (
              <select
                value={selectedChapter}
                onChange={(e) => setSelectedChapter(e.target.value)}
                className="w-full min-w-0 px-3.5 sm:px-4 py-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-navy-500"
              >
                <option value="">All 28 Chapters ({totalVerified} Questions)</option>
                {chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    Chapter {ch.chapter_number} – {ch.tamil_title} (
                    {ch.verified_total_questions ?? ch.total_questions} questions)
                  </option>
                ))}
              </select>
            );
          })()}
        </div>

        {/* Question types */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <label className="text-sm font-bold text-navy-900">
                2. Select Question Category
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedTypes.length === 0
                  ? 'Select one or more categories manually to start.'
                  : `${selectedTypes.length} ${selectedTypes.length === 1 ? 'category' : 'categories'} selected`}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => applyQuickFilter('all')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                All Types
              </button>
              <button
                onClick={() => applyQuickFilter('mcq')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                1-Mark MCQs Only
              </button>
              <button
                onClick={() => applyQuickFilter('short')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                Short Answers
              </button>
              <button
                onClick={() => applyQuickFilter('long')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                Long Answers Only
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {(['mcq', 'very_short', 'short', 'long'] as QuestionType[]).map((qt) => {
              const info = QUESTION_TYPE_LABELS[qt];
              const active = selectedTypes.includes(qt);
              const targetChapters = selectedChapter
                ? chapters.filter((c) => c.id === selectedChapter)
                : chapters;
              const qtCount = targetChapters.reduce(
                (sum, c) => sum + (c.verified_breakdown?.[qt] ?? c.breakdown[qt] ?? 0),
                0
              );
              return (
                <button
                  key={qt}
                  type="button"
                  onClick={() => toggleType(qt)}
                  className={`p-4 rounded-xl border-2 text-left transition-all flex items-center justify-between ${
                    active ? 'border-navy-700 bg-navy-50' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{info.ta}</div>
                    <div className="text-xs text-slate-500">
                      {info.marks} {info.marks === 1 ? 'mark' : 'marks'} each • {qtCount} questions
                    </div>
                  </div>
                  {active && <CheckCircle2 className="w-5 h-5 text-navy-700 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mode */}
        <div>
          <label className="block text-sm font-bold text-navy-900 mb-2">
            3. Practice Mode
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              onClick={() => setMode('standard')}
              className={`p-4 rounded-xl border-2 text-left ${
                mode === 'standard' ? 'border-navy-700 bg-navy-50' : 'border-slate-200'
              }`}
            >
              <div className="font-semibold text-sm text-slate-900">Standard Learning (5-Question Retry)</div>
              <div className="text-xs text-slate-500 mt-0.5">Start fresh or resume your unfinished session.</div>
            </button>
            <button
              onClick={() => setMode('incorrect_only')}
              className={`p-4 rounded-xl border-2 text-left ${
                mode === 'incorrect_only' ? 'border-red-600 bg-red-50' : 'border-slate-200'
              }`}
            >
              <div className="font-semibold text-sm text-red-800">Incorrect Questions Only</div>
              <div className="text-xs text-red-700/80 mt-0.5">Practice only questions you previously answered incorrectly.</div>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            disabled={starting}
            onClick={() => handleStart(false)}
            className="flex-1 min-w-0 sm:min-w-[200px] inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-white font-semibold text-sm disabled:opacity-60"
          >
            {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Start / Resume Learning Exam
          </button>
          <button
            disabled={starting}
            onClick={() => handleStart(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-sm"
          >
            <RotateCcw className="w-4 h-4" />
            Restart Fresh
          </button>
        </div>
      </div>
    </div>
  );
};
