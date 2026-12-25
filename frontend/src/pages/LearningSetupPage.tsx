import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  Loader2,
  MousePointerClick,
  Play,
  RotateCcw,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { apiRequest } from '../services/api';
import type { ChapterSummary, LearningSessionState, QuestionType, ShuffleMode } from '../types';
import {
  clearLearningSessionDrafts,
  formatLearningConfirmDetails,
  getInteractiveBadgeLabel,
  QUESTION_TYPE_LABELS,
  SHUFFLE_MODE_LABELS,
} from '../utils/format';

export const LearningSetupPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialChapter = searchParams.get('chapter') || '';

  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [unfinished, setUnfinished] = useState<LearningSessionState[]>([]);
  const [chapterScope, setChapterScope] = useState<'all' | 'custom'>(initialChapter ? 'custom' : 'all');
  const [selectedChapters, setSelectedChapters] = useState<string[]>(initialChapter ? [initialChapter] : []);
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>([]);
  const [interactiveTypes, setInteractiveTypes] = useState<Array<'very_short' | 'short'>>([]);
  const [mode, setMode] = useState<'standard' | 'incorrect_only'>('standard');
  const [shuffleMode, setShuffleMode] = useState<ShuffleMode>('original');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    { type: 'single'; session: LearningSessionState } | { type: 'all' } | null
  >(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  const toggleChapter = (id: string) => {
    setSelectedChapters((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleType = (qt: QuestionType) => {
    setInteractiveTypes([]);
    setSelectedTypes((prev) =>
      prev.includes(qt) ? prev.filter((x) => x !== qt) : [...prev, qt]
    );
  };

  const toggleInteractiveType = (qt: 'very_short' | 'short') => {
    setSelectedTypes([]);
    setMode('standard');
    setInteractiveTypes((prev) =>
      prev.includes(qt) ? prev.filter((x) => x !== qt) : [...prev, qt]
    );
  };

  const applyQuickFilter = (preset: 'all' | 'mcq' | 'short' | 'long') => {
    setInteractiveTypes([]);
    if (preset === 'all') setSelectedTypes(['mcq', 'very_short', 'short', 'long']);
    if (preset === 'mcq') setSelectedTypes(['mcq']);
    if (preset === 'short') setSelectedTypes(['very_short', 'short']);
    if (preset === 'long') setSelectedTypes(['long']);
  };

  const handleStart = async (restart = false) => {
    if (chapterScope === 'custom' && selectedChapters.length === 0) {
      setError('Please select at least one chapter.');
      return;
    }
    const isInteractive = interactiveTypes.length > 0;
    if (!isInteractive && selectedTypes.length === 0) {
      setError('Please select at least one question category.');
      return;
    }
    setError(null);
    setStarting(true);
    try {
      const session = await apiRequest<LearningSessionState>('/api/learning/start', {
        method: 'POST',
        body: JSON.stringify({
          chapter_id: null,
          chapter_ids: chapterScope === 'custom' ? selectedChapters : [],
          question_types: isInteractive ? interactiveTypes : selectedTypes,
          mode: isInteractive ? 'interactive_2m' : mode,
          shuffle_mode: shuffleMode,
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (deleteTarget.type === 'single') {
        const targetId = deleteTarget.session.id;
        await apiRequest(`/api/learning/sessions/${targetId}`, { method: 'DELETE' });
        clearLearningSessionDrafts([targetId]);
        setUnfinished((prev) => prev.filter((item) => item.id !== targetId));
      } else {
        const res = await apiRequest<{ deleted_count: number; deleted_session_ids: string[] }>(
          '/api/learning/sessions',
          { method: 'DELETE' }
        );
        clearLearningSessionDrafts(res.deleted_session_ids || unfinished.map((item) => item.id));
        setUnfinished([]);
      }
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-navy-900 text-sm">
              Continue from where you stopped
            </div>
            {unfinished.length >= 2 && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget({ type: 'all' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear All ({unfinished.length})
              </button>
            )}
          </div>
          {deleteError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {deleteError}
            </div>
          )}
          <div className="space-y-2">
            {unfinished.map((s) => (
              <div
                key={s.id}
                className="bg-white rounded-xl border border-navy-100 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900 flex flex-wrap items-center gap-2">
                    <span>{s.chapter_title}</span>
                    {s.mode === 'interactive_2m' && (
                      <span className="px-2 py-0.5 rounded-full bg-navy-100 text-navy-800 text-[10px] font-bold">
                        {getInteractiveBadgeLabel(s.question_types)}
                      </span>
                    )}
                    {s.shuffle_mode && s.shuffle_mode !== 'original' && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold">
                        {SHUFFLE_MODE_LABELS[s.shuffle_mode]?.title}
                      </span>
                    )}
                  </div>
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
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget({ type: 'single', session: s });
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/learning/session/${s.id}`)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    Continue <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Setup Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 space-y-6 shadow-sm">
        {/* Chapter select (All 28 or Single / Multi-Chapter) */}
        <div>
          {(() => {
            const totalVerified = chapters.reduce(
              (acc, c) => acc + (c.verified_total_questions ?? c.total_questions),
              0
            );
            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-sm font-bold text-navy-900">
                    1. Select Chapters
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setChapterScope('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${chapterScope === 'all'
                        ? 'bg-navy-900 text-white border-navy-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                      All 28 Chapters ({totalVerified})
                    </button>
                    <button
                      type="button"
                      onClick={() => setChapterScope('custom')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${chapterScope === 'custom'
                        ? 'bg-navy-900 text-white border-navy-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                      Choose Chapters ({selectedChapters.length} selected)
                    </button>
                  </div>
                </div>

                {chapterScope === 'custom' && (
                  <div className="border border-slate-200 rounded-xl p-3 space-y-2.5 bg-slate-50/40">
                    <div className="flex items-center justify-between text-xs px-1">
                      <span className="font-semibold text-slate-700">
                        Select single or multiple chapters ({selectedChapters.length} selected)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedChapters(chapters.map((c) => c.id))}
                          className="text-navy-700 hover:underline font-semibold"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedChapters([])}
                          className="text-slate-500 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                      {chapters.map((ch) => (
                        <label
                          key={ch.id}
                          className={`flex items-center gap-2 text-xs p-2 rounded-lg border cursor-pointer transition-colors ${selectedChapters.includes(ch.id)
                            ? 'bg-navy-50 border-navy-300 text-navy-950 font-medium'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                            }`}
                        >
                          <input
                            type="checkbox"
                            checked={selectedChapters.includes(ch.id)}
                            onChange={() => toggleChapter(ch.id)}
                            className="accent-navy-800 shrink-0"
                          />
                          <span className="truncate">
                            Ch {ch.chapter_number} – {ch.tamil_title} (
                            {ch.verified_total_questions ?? ch.total_questions})
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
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
                {interactiveTypes.length > 0
                  ? `${getInteractiveBadgeLabel(interactiveTypes)} selected — click-to-select & click-to-place blanks.`
                  : selectedTypes.length === 0
                    ? 'Select one or more categories manually to start.'
                    : `${selectedTypes.length} ${selectedTypes.length === 1 ? 'category' : 'categories'} selected`}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyQuickFilter('all')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                All Types
              </button>
              <button
                type="button"
                onClick={() => applyQuickFilter('mcq')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                1-Mark MCQs Only
              </button>
              <button
                type="button"
                onClick={() => applyQuickFilter('short')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                Short Answers
              </button>
              <button
                type="button"
                onClick={() => applyQuickFilter('long')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
              >
                Long Answers Only
              </button>
            </div>
          </div>

          {(() => {
            const targetChapters =
              chapterScope === 'custom'
                ? chapters.filter((c) => selectedChapters.includes(c.id))
                : chapters;
            const countForType = (qt: QuestionType) =>
              targetChapters.reduce(
                (sum, c) => sum + (c.verified_breakdown?.[qt] ?? c.breakdown[qt] ?? 0),
                0
              );

            return (
              <div className="grid sm:grid-cols-2 gap-3">
                {(['mcq', 'very_short', 'short', 'long'] as QuestionType[]).map((qt) => {
                  const info = QUESTION_TYPE_LABELS[qt];
                  const active = interactiveTypes.length === 0 && selectedTypes.includes(qt);
                  const qtCount = countForType(qt);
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

                {(
                  [
                    {
                      qt: 'very_short' as const,
                      title: 'Interactive 2-Marks',
                      marksLabel: '2 marks each',
                      desc: 'Click-to-select & click-to-place blanks for 2-mark questions.',
                    },
                    {
                      qt: 'short' as const,
                      title: 'Interactive 3-Marks',
                      marksLabel: '3 marks each',
                      desc: 'Click-to-select & click-to-place blanks for 3-mark questions.',
                    },
                  ] as const
                ).map((item) => {
                  const active = interactiveTypes.includes(item.qt);
                  const qtCount = countForType(item.qt);
                  return (
                    <button
                      key={`interactive_${item.qt}`}
                      type="button"
                      onClick={() => toggleInteractiveType(item.qt)}
                      className={`p-4 rounded-xl border-2 text-left transition-all flex items-start justify-between gap-2 ${
                        active
                          ? 'border-emerald-600 bg-emerald-50/70'
                          : 'border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      <div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold mb-1.5">
                          <MousePointerClick className="w-3 h-3" /> NEW SECTION
                        </span>
                        <div className="font-semibold text-sm text-navy-900">{item.title}</div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {item.marksLabel} • {qtCount} questions
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{item.desc}</div>
                      </div>
                      {active && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />}
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>

        {/* Practice Mode */}
        <div>
          <label className="block text-sm font-bold text-navy-900 mb-2">
            3. Practice Mode
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMode('standard')}
              className={`p-4 rounded-xl border-2 text-left ${
                mode === 'standard' ? 'border-navy-700 bg-navy-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="font-semibold text-sm text-slate-900">Standard Learning</div>
              <div className="text-xs text-slate-500 mt-0.5">
                Round mastery for MCQs, Point checklist, or Interactive blanks.
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                if (interactiveTypes.length > 0) {
                  setSelectedTypes(interactiveTypes);
                  setInteractiveTypes([]);
                }
                setMode('incorrect_only');
              }}
              className={`p-4 rounded-xl border-2 text-left ${
                mode === 'incorrect_only' ? 'border-red-600 bg-red-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="font-semibold text-sm text-red-800">Incorrect Questions Only</div>
              <div className="text-xs text-red-700/80 mt-0.5">
                Practice only questions you previously answered incorrectly.
              </div>
            </button>
          </div>
        </div>

        {/* Question & Option Shuffling (4 Configurations) */}
        <div>
          <label className="text-sm font-bold text-navy-900 mb-2 flex items-center gap-1.5">
            <Shuffle className="w-4 h-4 text-navy-700" />
            4. Question & Answer Option Order
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            {(['original', 'mix_questions', 'mix_options', 'mix_both'] as ShuffleMode[]).map((sm) => {
              const info = SHUFFLE_MODE_LABELS[sm];
              const active = shuffleMode === sm;
              return (
                <button
                  key={sm}
                  type="button"
                  onClick={() => setShuffleMode(sm)}
                  className={`p-3.5 rounded-xl border-2 text-left transition-all flex items-start justify-between gap-2 ${active ? 'border-navy-700 bg-navy-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                >
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{info.title}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{info.sub}</div>
                  </div>
                  {active && <CheckCircle2 className="w-4 h-4 text-navy-700 shrink-0 mt-0.5" />}
                </button>
              );
            })}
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

      <ConfirmModal
        open={deleteTarget !== null}
        title={
          deleteTarget?.type === 'all'
            ? `Delete all ${unfinished.length} unfinished sessions?`
            : 'Delete unfinished learning session?'
        }
        description={
          deleteTarget?.type === 'all'
            ? 'This will permanently delete all unfinished sessions listed above along with their saved attempt history and Dashboard stats.'
            : 'This will permanently remove this unfinished session and revert any attempt history recorded inside it.'
        }
        details={
          deleteTarget?.type === 'single'
            ? formatLearningConfirmDetails(deleteTarget.session)
            : deleteTarget?.type === 'all'
              ? `${unfinished.length} unfinished learning sessions will be deleted.`
              : null
        }
        confirmLabel={deleteTarget?.type === 'all' ? 'Delete All' : 'Delete Session'}
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
