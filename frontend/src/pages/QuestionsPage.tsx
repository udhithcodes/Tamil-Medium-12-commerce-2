import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Eye,
  EyeOff,
  FileText,
  Lightbulb,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { RichAnswerText } from '../components/RichAnswerText';
import { apiRequest } from '../services/api';
import type {
  ChapterSummary,
  DescriptiveQuestionBankResponse,
  DescriptiveQuestionType,
} from '../types';

const CATEGORY_TABS: Array<{
  type: DescriptiveQuestionType;
  label: string;
  marksBadge: string;
  sub: string;
}> = [
  {
    type: 'very_short',
    label: '2M Questions',
    marksBadge: '2 Marks',
    sub: 'Very Short Answer',
  },
  {
    type: 'short',
    label: '3M Questions',
    marksBadge: '3 Marks',
    sub: 'Short Answer',
  },
  {
    type: 'long',
    label: '5M Questions',
    marksBadge: '5 Marks',
    sub: 'Long Answer',
  },
];

export const QuestionsPage: React.FC = () => {
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [activeType, setActiveType] = useState<DescriptiveQuestionType>('very_short');
  const [chapterId, setChapterId] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [data, setData] = useState<DescriptiveQuestionBankResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showAllAnswers, setShowAllAnswers] = useState<boolean>(false);

  useEffect(() => {
    apiRequest<{ chapters: ChapterSummary[] }>('/api/chapters')
      .then((res) => setChapters(res.chapters))
      .catch(() => {
        // chapters dropdown degrades gracefully if unavailable
      });
  }, []);

  // Debounce search query slightly so Tamil typing stays smooth
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(searchInput), 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ question_type: activeType });
    if (chapterId) params.set('chapter_id', chapterId);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    try {
      const res = await apiRequest<DescriptiveQuestionBankResponse>(
        `/api/chapters/questions-bank?${params.toString()}`
      );
      setData(res);
    } catch (err) {
      setError((err as Error).message || 'Unable to load questions.');
    } finally {
      setLoading(false);
    }
  }, [activeType, chapterId, searchQuery]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  const handleSelectTab = (qt: DescriptiveQuestionType) => {
    if (qt === activeType) return;
    setActiveType(qt);
    setShowAllAnswers(false);
    setRevealedIds({});
  };

  const toggleSingleAnswer = (qid: string) => {
    setRevealedIds((prev) => ({
      ...prev,
      [qid]: !prev[qid],
    }));
  };

  const handleToggleAllAnswers = () => {
    if (!data || data.answers_locked || data.questions.length === 0) return;
    if (showAllAnswers) {
      setShowAllAnswers(false);
      setRevealedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const q of data.questions) {
        next[q.id] = true;
      }
      setShowAllAnswers(true);
      setRevealedIds(next);
    }
  };

  const questions = data?.questions ?? [];
  const counts = data?.counts ?? { very_short: 0, short: 0, long: 0 };
  const answersLocked = Boolean(data?.answers_locked);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-espresso flex items-center gap-2.5">
            <FileText className="w-7 h-7 text-espresso shrink-0" />
            Questions
          </h1>
          <p className="text-sm text-espresso-secondary mt-1">
            Browse 2M, 3M, and 5M study questions across all 28 chapters. Answers remain hidden until
            you reveal them.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3.5 py-2 rounded-xl bg-ivory border border-sand-border text-xs font-bold text-espresso tabular-nums">
            Showing {questions.length} {activeType === 'very_short' ? '2M' : activeType === 'short' ? '3M' : '5M'}{' '}
            {questions.length === 1 ? 'Question' : 'Questions'}
          </span>
        </div>
      </div>

      {/* Strictly 2M / 3M / 5M Tabs (No 1M MCQs) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {CATEGORY_TABS.map((tab) => {
          const active = activeType === tab.type;
          const tabCount = counts[tab.type] ?? 0;
          return (
            <button
              key={tab.type}
              type="button"
              onClick={() => handleSelectTab(tab.type)}
              className={`p-4 rounded-2xl border-2 text-left transition-all flex items-center justify-between gap-3 ${active
                ? 'border-espresso bg-sand-selected shadow-sm'
                : 'border-sand-border bg-cream hover:border-champagne hover:bg-ivory'
                }`}
            >
              <div>
                <div className="text-xs font-semibold text-espresso-secondary">{tab.sub}</div>
                <div className="font-display text-base sm:text-lg font-bold text-espresso mt-0.5">
                  {tab.label}
                </div>
              </div>
              <div className="text-right shrink-0">
                <span
                  className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold tabular-nums ${active
                    ? 'bg-espresso text-ivory'
                    : 'bg-ivory border border-sand-border text-espresso'
                    }`}
                >
                  {tabCount}
                </span>
                <div className="text-[11px] text-taupe mt-1">{tab.marksBadge}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Chapter Dropdown, Search Bar & Show/Hide All Answers */}
      <div className="card-editorial p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-espresso-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search Tamil questions or chapter name..."
            className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-sand-border bg-ivory text-sm text-espresso placeholder:text-taupe focus:outline-none focus:border-espresso"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-taupe hover:text-espresso"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 min-w-0 shrink-0">
          <select
            value={chapterId}
            onChange={(e) => {
              setChapterId(e.target.value);
              setShowAllAnswers(false);
              setRevealedIds({});
            }}
            aria-label="Filter by chapter"
            className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-sand-border bg-ivory text-sm text-espresso font-medium focus:outline-none focus:border-espresso sm:w-[260px]"
          >
            <option value="">All Chapters (1–28)</option>
            {chapters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                Chapter {ch.chapter_number} – {ch.tamil_title}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={answersLocked || loading || questions.length === 0}
            onClick={handleToggleAllAnswers}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-champagne bg-sand-selected hover:bg-champagne text-espresso text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {showAllAnswers ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            {showAllAnswers ? 'Hide All Answers' : 'Show All Answers'}
          </button>
        </div>
      </div>

      {/* Real Exam Active Secrecy Notice */}
      {answersLocked && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Real Exam in Progress</div>
            <p className="text-xs sm:text-sm text-amber-900 mt-0.5">
              Answers are temporarily locked while you have an active timed Real Exam open. Submit
              your exam first to unlock answers here.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Questions List */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-espresso gap-3">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span>Loading questions...</span>
        </div>
      ) : questions.length === 0 ? (
        <div className="card-editorial p-8 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-taupe mx-auto" />
          <div className="font-display font-bold text-base text-espresso">No matching questions</div>
          <p className="text-xs sm:text-sm text-espresso-secondary">
            Try clearing your search filter or choosing All Chapters.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {questions.map((q, idx) => {
            const isRevealed = !answersLocked && (showAllAnswers || Boolean(revealedIds[q.id]));
            return (
              <div key={q.id} className="card-editorial p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-sand-border">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-0.5 rounded-full bg-espresso text-ivory font-bold">
                      #{idx + 1}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-sand-selected text-espresso font-semibold border border-champagne/60">
                      Chapter {q.chapter_number} – {q.chapter_title}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-ivory border border-sand-border text-espresso-secondary font-medium">
                      Q{q.question_number} • {q.marks} Marks
                    </span>
                  </div>
                  {q.source_page && (
                    <span className="text-[11px] text-taupe font-medium">
                      PDF Page {q.source_page}
                    </span>
                  )}
                </div>

                <h2 className="text-base sm:text-lg font-bold text-espresso leading-relaxed break-words">
                  {q.question_text}
                </h2>

                <div>
                  <button
                    type="button"
                    disabled={answersLocked}
                    onClick={() => toggleSingleAnswer(q.id)}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 ${isRevealed
                      ? 'bg-sand-selected border border-champagne text-espresso hover:bg-champagne'
                      : 'btn-primary'
                      }`}
                  >
                    {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    {answersLocked
                      ? 'Answer Locked During Active Exam'
                      : isRevealed
                        ? 'Hide Answer'
                        : 'Show Answer'}
                  </button>
                </div>

                {isRevealed && (
                  <div className="space-y-3 pt-1 min-w-0">
                    {q.easy_answer_text && (
                      <div className="rounded-xl border border-amber-300/80 bg-amber-50/75 p-4 space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold text-amber-950 uppercase tracking-wide flex items-center gap-1.5">
                            <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            Easy Understanding Answer • எளிய விளக்கம்
                          </div>
                          <span className="text-[11px] font-medium text-amber-900">
                            For easy understanding
                          </span>
                        </div>
                        <RichAnswerText text={q.easy_answer_text} className="text-sm sm:text-base break-words" />
                      </div>
                    )}

                    {q.answer_text && (
                      <div className="rounded-xl border border-sand-border bg-ivory p-4 space-y-2 min-w-0">
                        <div className="text-xs font-bold text-espresso-secondary uppercase tracking-wide">
                          Official Textbook Answer
                        </div>
                        <RichAnswerText text={q.answer_text} className="text-sm sm:text-base break-words" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
