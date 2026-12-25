import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ClipboardCheck, ListChecks, Loader2, Play, ShieldAlert, Sparkles } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { ChapterSummary, ExamAvailability } from '../types';

export const RealExamSetupPage: React.FC = () => {
  const navigate = useNavigate();
  const [availability, setAvailability] = useState<ExamAvailability | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [examMode, setExamMode] = useState<'100_q' | 'all_mcq' | '150_q' | 'full_syllabus' | 'chapter_wise'>('100_q');
  const [includeDescriptive, setIncludeDescriptive] = useState(false);
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<ExamAvailability>('/api/exams/availability'),
      apiRequest<{ chapters: ChapterSummary[] }>('/api/chapters'),
    ])
      .then(([av, ch]) => {
        setAvailability(av);
        setChapters(ch.chapters);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const query = selectedChapters.length > 0 ? `?chapter_ids=${selectedChapters.join(',')}` : '';
    apiRequest<ExamAvailability>(`/api/exams/availability${query}`).then(setAvailability);
  }, [selectedChapters]);

  const toggleChapter = (id: string) => {
    setSelectedChapters((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleProceed = () => {
    setError(null);
    if (!availability) return;

    const eligibleCount = includeDescriptive
      ? availability.total_mixed_count
      : availability.mcq_only_count;

    if (examMode === '100_q' && eligibleCount < 100) {
      setError(
        `Only ${eligibleCount} verified eligible questions are available for a 100-question exam. Enable "Include Descriptive Questions" or choose Full Syllabus.`
      );
      return;
    }
    if (examMode === '150_q' && eligibleCount < 150) {
      setError(
        `Only ${eligibleCount} verified eligible questions are available (the PDF contains ${availability.mcq_only_count} verified MCQs). Enable "Include Descriptive Questions" for a 150-question mixed exam.`
      );
      return;
    }
    if (examMode === 'chapter_wise' && selectedChapters.length === 0) {
      setError('Please select at least one chapter for a chapter-wise exam.');
      return;
    }

    sessionStorage.setItem(
      'pending_real_exam_config',
      JSON.stringify({
        exam_mode: examMode,
        chapter_ids: examMode === 'chapter_wise' ? selectedChapters : [],
        include_descriptive: examMode === 'all_mcq' ? false : includeDescriptive,
        duration_minutes: durationMinutes,
      })
    );
    navigate('/exam/instructions');
  };

  if (loading || !availability) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-navy-800">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span>Checking question bank availability...</span>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2.5">
          <ClipboardCheck className="w-7 h-7 text-navy-700" />
          Real Exam Setup
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Realistic timed examination with balanced chapter randomization on the backend. Answer keys and explanations remain hidden during the exam.
        </p>
      </div>

      {/* Live DB availability stats */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-2xl font-bold text-navy-900 tabular-nums">{availability.mcq_only_count}</div>
          <div className="text-xs text-slate-600 mt-0.5">Verified 1-Mark MCQs</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-2xl font-bold text-navy-900 tabular-nums">{availability.descriptive_count}</div>
          <div className="text-xs text-slate-600 mt-0.5">Very Short / Short / Long Answers</div>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-4">
          <div className="text-2xl font-bold text-emerald-700 tabular-nums">{availability.total_mixed_count}</div>
          <div className="text-xs text-slate-600 mt-0.5">Total Eligible Questions</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 space-y-6 shadow-sm">
        {/* Exam mode selection */}
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-navy-900">
              1. Select Examination Type
            </label>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose a standard exam mode below, or pick the separate All 1-Mark MCQs exam.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {[
              { id: '100_q', title: '100-Question Exam', sub: 'Balanced 100-question simulation', dur: 90 },
              { id: '150_q', title: '150-Question Exam', sub: 'Mixed MCQ + Descriptive (150 questions)', dur: 150 },
              { id: 'full_syllabus', title: 'Full Syllabus Exam', sub: 'All eligible published questions', dur: 180 },
              { id: 'chapter_wise', title: 'Chapter-wise Exam', sub: 'Custom selection of chapters', dur: 45 },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  const nextMode = m.id as typeof examMode;
                  setExamMode(nextMode);
                  setDurationMinutes(m.dur);
                  if (nextMode === '150_q' && !availability.can_start_150_mcq) {
                    setIncludeDescriptive(true);
                  }
                }}
                className={`p-4 rounded-xl border-2 text-left transition-all flex items-start justify-between gap-2 ${
                  examMode === m.id ? 'border-navy-800 bg-navy-50' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="font-bold text-sm text-navy-900">{m.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{m.sub}</div>
                </div>
                {examMode === m.id && <CheckCircle2 className="w-5 h-5 text-navy-800 shrink-0" />}
              </button>
            ))}
          </div>

          {/* Separated 1-Mark MCQs Only section */}
          <div className="pt-4 border-t border-dashed border-slate-300 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <ListChecks className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Separate Section — All 1-Mark MCQs Only</span>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                1-MARK MCQs ONLY • NO DESCRIPTIVE
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setExamMode('all_mcq');
                setDurationMinutes(120);
                setIncludeDescriptive(false);
              }}
              className={`w-full p-4 rounded-xl border-2 text-left transition-all flex items-start justify-between gap-3 ${
                examMode === 'all_mcq'
                  ? 'border-emerald-600 bg-emerald-50/70'
                  : 'border-emerald-200 bg-emerald-50/20 hover:border-emerald-400'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                    <Sparkles className="w-3 h-3" /> SEPARATE MCQ EXAM
                  </span>
                  <span className="text-[11px] font-medium text-emerald-800">
                    All 28 Chapters • Random Order • Auto-Graded
                  </span>
                </div>
                <div className="font-bold text-sm text-navy-900">
                  All 1-Mark MCQs ({availability.mcq_only_count} Questions)
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  All {availability.mcq_only_count} verified 1-mark MCQs in random order (separate from 2M / 3M / 5M exams above).
                </div>
              </div>
              {examMode === 'all_mcq' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-1" />}
            </button>
          </div>
        </div>

        {/* Include descriptive toggle */}
        {examMode !== 'all_mcq' ? (
          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <div className="font-semibold text-sm text-slate-900">
                Include Descriptive Questions (Very Short / Short / Long)
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Required for 150-question exams (the PDF has {availability.mcq_only_count} verified MCQs). Descriptive answers are never auto-marked wrong and go to manual review.
              </p>
            </div>
            <input
              type="checkbox"
              checked={includeDescriptive}
              onChange={(e) => setIncludeDescriptive(e.target.checked)}
              className="w-5 h-5 mt-1 accent-navy-800 shrink-0"
            />
          </div>
        ) : (
          <div className="p-3.5 sm:p-4 rounded-xl bg-navy-50 border border-navy-200 text-xs text-navy-900">
            <strong>All 1-Mark MCQs Mode:</strong> Includes all {availability.mcq_only_count} verified 1-mark MCQs from all 28 chapters in randomized order (100% auto-graded).
          </div>
        )}

        {/* Chapter picker for chapter-wise */}
        {examMode === 'chapter_wise' && (
          <div>
            <label className="block text-sm font-bold text-navy-900 mb-2">
              Select Chapters ({selectedChapters.length} selected)
            </label>
            <div className="grid sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto border border-slate-200 rounded-xl p-3">
              {chapters.map((ch) => (
                <label
                  key={ch.id}
                  className="flex items-center gap-2 text-xs p-2 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedChapters.includes(ch.id)}
                    onChange={() => toggleChapter(ch.id)}
                    className="accent-navy-800"
                  />
                  <span>
                    Chapter {ch.chapter_number} – {ch.tamil_title}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Duration */}
        <div className="pt-6 border-t border-slate-200">
          <label className="block text-sm font-bold text-navy-900 mb-2">
            2. Duration (Minutes)
          </label>
          <input
            type="number"
            min={5}
            max={300}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
            className="w-full sm:w-44 px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold tabular-nums"
          />
        </div>

        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            <strong>Important Rule:</strong> Once the Real Exam starts, the countdown runs using server timestamps. Closing your browser will not pause the clock, and answers auto-save continuously.
          </span>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          onClick={handleProceed}
          className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-semibold text-sm flex items-center justify-center gap-2"
        >
          <Play className="w-4 h-4" /> Proceed to Instructions
        </button>
      </div>
    </div>
  );
};
