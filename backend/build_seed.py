#!/usr/bin/env python3
"""
Validates all transcribed chapter JSON files, builds:
  - supabase/seed/questions_master.json
  - supabase/seed/extraction_completeness_report.json
  - supabase/seed/EXTRACTION_REPORT.md
  - supabase/seed/001_questions_seed.sql
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEED_DIR = ROOT / "supabase" / "seed"
CHAPTERS_DIR = SEED_DIR / "chapters"

TYPE_LABELS_TA = {
    "mcq": "சரியான விடையை தேர்ந்தெடு (MCQ)",
    "very_short": "குறு வினாக்கள் (Very Short)",
    "short": "சிறு வினாக்கள் (Short Answer)",
    "long": "பெரு வினாக்கள் (Long Answer)",
}


def sql_str(val: str | None) -> str:
    if val is None:
        return "NULL"
    return "'" + val.replace("'", "''") + "'"


def sql_json(val) -> str:
    if val is None:
        return "NULL"
    encoded = json.dumps(val, ensure_ascii=False)
    return "'" + encoded.replace("'", "''") + "'::jsonb"


def main() -> int:
    part_files = sorted(CHAPTERS_DIR.glob("part*.json"))
    if not part_files:
        print("No chapter JSON files found!", file=sys.stderr)
        return 1

    chapters: list[dict] = []
    for pf in part_files:
        with pf.open(encoding="utf-8") as f:
            chapters.extend(json.load(f))

    chapters.sort(key=lambda c: c["chapter_number"])

    # Validate completeness and uniqueness
    chapter_nums = [c["chapter_number"] for c in chapters]
    expected_nums = list(range(1, 29))
    assert chapter_nums == expected_nums, f"Chapter mismatch: {chapter_nums}"

    type_counts: Counter[str] = Counter()
    verified_count = 0
    unverified_count = 0
    flagged_questions: list[dict] = []
    total_questions = 0
    duplicates: list[str] = []
    chapter_summaries: list[dict] = []
    all_questions_flat: list[dict] = []

    for ch in chapters:
        ch_num = ch["chapter_number"]
        seen_keys: set[tuple[str, str]] = set()
        ch_counts: Counter[str] = Counter()
        for q in ch["questions"]:
            key = (q["question_type"], str(q["question_number"]))
            if key in seen_keys:
                duplicates.append(f"Ch {ch_num} {key}")
            seen_keys.add(key)

            qtype = q["question_type"]
            assert qtype in TYPE_LABELS_TA, f"Invalid type {qtype} in Ch {ch_num}"
            assert q["marks"] in (1, 2, 3, 5), f"Unexpected marks {q['marks']}"
            assert q["question_text"].strip(), f"Empty question text in Ch {ch_num} {key}"
            assert isinstance(q["source_page"], int) and 2 <= q["source_page"] <= 73, (
                f"Bad source_page {q['source_page']} in Ch {ch_num} {key}"
            )

            if qtype == "mcq":
                assert q["options"] and len(q["options"]) == 4, f"MCQ options != 4 in Ch {ch_num} {key}"
                if q["correct_answer"] is not None:
                    assert q["correct_answer"] in ("அ", "ஆ", "இ", "ஈ"), (
                        f"Invalid correct_answer {q['correct_answer']} in Ch {ch_num} {key}"
                    )

            type_counts[qtype] += 1
            ch_counts[qtype] += 1
            total_questions += 1

            if q["is_verified"]:
                verified_count += 1
            else:
                unverified_count += 1

            if q.get("needs_review"):
                flagged_questions.append({
                    "chapter_number": ch_num,
                    "question_type": qtype,
                    "question_number": q["question_number"],
                    "source_page": q["source_page"],
                    "question_text": q["question_text"],
                    "is_verified": q["is_verified"],
                    "review_note": q.get("review_note"),
                })

            all_questions_flat.append({
                "chapter_number": ch_num,
                "chapter_title": ch["tamil_title"],
                **q,
            })

        chapter_summaries.append({
            "chapter_number": ch_num,
            "tamil_title": ch["tamil_title"],
            "source_pages": ch["source_pages"],
            "total": len(ch["questions"]),
            "mcq": ch_counts["mcq"],
            "very_short": ch_counts["very_short"],
            "short": ch_counts["short"],
            "long": ch_counts["long"],
        })

    if duplicates:
        print(f"Duplicates found: {duplicates}", file=sys.stderr)
        return 1

    # Write master JSON
    master_payload = {
        "source_document": "12th Commerce New Study Materials TM 2026–2027 (Mr. P. Vaheeswaran)",
        "total_pages": 73,
        "total_chapters": len(chapters),
        "total_questions": total_questions,
        "marks_basis": "TN_12TH_COMMERCE_STANDARD_PATTERN (MCQ=1, குறு வினா=2, சிறு வினா=3, பெரு வினா=5)",
        "chapters": chapters,
    }
    (SEED_DIR / "questions_master.json").write_text(
        json.dumps(master_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Write completeness report JSON
    report = {
        "source_document": master_payload["source_document"],
        "total_pages": 73,
        "cover_page": 1,
        "content_pages_covered": "2-73",
        "total_chapters": len(chapters),
        "total_questions": total_questions,
        "verified_questions": verified_count,
        "unverified_questions": unverified_count,
        "flagged_for_review": len(flagged_questions),
        "breakdown_by_type": dict(type_counts),
        "verified_mcqs_available_for_real_exam": sum(
            1 for q in all_questions_flat
            if q["question_type"] == "mcq" and q["is_verified"] and q["correct_answer"]
        ),
        "chapter_summaries": chapter_summaries,
        "flagged_questions": flagged_questions,
        "notes": [
            "All 73 pages were visually inspected directly from rendered page screenshots because PDF OCR text used legacy Bamini font encoding.",
            "Original Tamil text, spelling quirks, and textbook phrasing are preserved faithfully without silent rewrites.",
            "Questions with missing bold answer markers, diagram images, or textbook printing inconsistencies are flagged with needs_review=true for admin verification.",
            "Marks are assigned using the verified Tamil Nadu State Board Class 12 Commerce exam pattern (MCQ: 1, குறு வினா: 2, சிறு வினா: 3, பெரு வினா: 5) and can be edited by an administrator.",
        ],
    }
    (SEED_DIR / "extraction_completeness_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Write human-readable Markdown report
    md_lines = [
        "# PDF Extraction Completeness Report",
        "",
        f"**Source Document:** {report['source_document']}",
        "**Total Pages:** 73 (Page 1: Cover Page, Pages 2–73: All 28 Chapters)",
        f"**Total Chapters:** {report['total_chapters']}",
        f"**Total Questions Extracted:** {report['total_questions']}",
        f"**Verified Questions:** {report['verified_questions']}",
        f"**Unverified (Blocked from Auto-Graded Real Exam until Admin Verifies):** {report['unverified_questions']}",
        f"**Flagged for Admin Review:** {report['flagged_for_review']}",
        "",
        "## Breakdown by Question Type",
        "",
        "| Question Type | Count | Standard Marks |",
        "| --- | ---: | ---: |",
        f"| சரியான விடையை தேர்ந்தெடு (MCQ) | {type_counts['mcq']} | 1 |",
        f"| குறு வினாக்கள் (Very Short) | {type_counts['very_short']} | 2 |",
        f"| சிறு வினாக்கள் (Short Answer) | {type_counts['short']} | 3 |",
        f"| பெரு வினாக்கள் (Long Answer) | {type_counts['long']} | 5 |",
        f"| **Total** | **{total_questions}** | — |",
        "",
        f"**Verified MCQs ready for auto-graded Real Exam:** {report['verified_mcqs_available_for_real_exam']} / {type_counts['mcq']}",
        "> Note: For a 150-question Real Exam, the platform accurately supports MCQ + descriptive mixed syllabus or reports when fewer than 150 auto-gradable MCQs exist rather than inventing fake questions.",
        "",
        "## Chapter-by-Chapter Coverage",
        "",
        "| Ch | Tamil Title | Pages | MCQ | குறு | சிறு | பெரு | Total |",
        "| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for cs in chapter_summaries:
        md_lines.append(
            f"| {cs['chapter_number']} | {cs['tamil_title']} | {cs['source_pages']} | "
            f"{cs['mcq']} | {cs['very_short']} | {cs['short']} | {cs['long']} | **{cs['total']}** |"
        )

    md_lines.extend([
        "",
        "## Questions Flagged for Admin Review",
        "",
        "| Ch | Type | Q# | Page | Verified | Note |",
        "| ---: | --- | --- | ---: | --- | --- |",
    ])
    for fq in flagged_questions:
        md_lines.append(
            f"| {fq['chapter_number']} | {fq['question_type']} | {fq['question_number']} | "
            f"{fq['source_page']} | {'Yes' if fq['is_verified'] else 'No'} | {fq['review_note']} |"
        )

    (SEED_DIR / "EXTRACTION_REPORT.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    # Write idempotent PostgreSQL seed script
    sql_lines = [
        "-- =============================================================================",
        "-- Tamil Nadu 12th Commerce Study Material Seed Data (2026-2027 Tamil Medium)",
        f"-- Auto-generated from verified page-by-page transcription ({len(chapters)} chapters, {total_questions} questions)",
        "-- =============================================================================",
        "",
        "BEGIN;",
        "",
    ]

    for ch in chapters:
        sql_lines.append(
            "INSERT INTO public.chapters (chapter_number, tamil_title, source_pages, display_order, is_published) "
            f"VALUES ({ch['chapter_number']}, {sql_str(ch['tamil_title'])}, {sql_str(ch['source_pages'])}, {ch['chapter_number']}, TRUE) "
            "ON CONFLICT (chapter_number) DO UPDATE SET "
            "tamil_title = EXCLUDED.tamil_title, source_pages = EXCLUDED.source_pages, display_order = EXCLUDED.display_order;"
        )

    sql_lines.append("")

    for ch in chapters:
        ch_num = ch["chapter_number"]
        for q in ch["questions"]:
            sql_lines.append(
                "INSERT INTO public.questions ("
                "chapter_id, question_number, question_type, marks, marks_basis, "
                "question_text, options, correct_answer, answer_text, explanation, "
                "source_page, is_verified, needs_review, review_note, is_published"
                ") VALUES ("
                f"(SELECT id FROM public.chapters WHERE chapter_number = {ch_num}), "
                f"{sql_str(str(q['question_number']))}, "
                f"{sql_str(q['question_type'])}, "
                f"{q['marks']}, "
                "'TN_12TH_COMMERCE_STANDARD_PATTERN', "
                f"{sql_str(q['question_text'])}, "
                f"{sql_json(q['options'])}, "
                f"{sql_str(q['correct_answer'])}, "
                f"{sql_str(q['answer_text'])}, "
                f"{sql_str(q['explanation'])}, "
                f"{q['source_page']}, "
                f"{'TRUE' if q['is_verified'] else 'FALSE'}, "
                f"{'TRUE' if q.get('needs_review') else 'FALSE'}, "
                f"{sql_str(q.get('review_note'))}, "
                "TRUE"
                ") ON CONFLICT (chapter_id, question_type, question_number) DO UPDATE SET "
                "marks = EXCLUDED.marks, "
                "question_text = EXCLUDED.question_text, "
                "options = EXCLUDED.options, "
                "correct_answer = EXCLUDED.correct_answer, "
                "answer_text = EXCLUDED.answer_text, "
                "source_page = EXCLUDED.source_page, "
                "is_verified = EXCLUDED.is_verified, "
                "needs_review = EXCLUDED.needs_review, "
                "review_note = EXCLUDED.review_note;"
            )

    sql_lines.extend([
        "",
        "INSERT INTO public.extraction_reports ("
        "source_document, total_pages, total_chapters, total_questions, "
        "verified_questions, flagged_for_review, breakdown_by_type, report_notes"
        ") VALUES ("
        f"{sql_str(report['source_document'])}, "
        "73, "
        f"{len(chapters)}, "
        f"{total_questions}, "
        f"{verified_count}, "
        f"{len(flagged_questions)}, "
        f"{sql_json(dict(type_counts))}, "
        f"{sql_str(' '.join(report['notes']))}"
        ");",
        "",
        "COMMIT;",
        "",
    ])

    (SEED_DIR / "001_questions_seed.sql").write_text("\n".join(sql_lines), encoding="utf-8")

    print(
        f"SUCCESS: {len(chapters)} chapters, {total_questions} questions "
        f"({dict(type_counts)}), verified={verified_count}, unverified={unverified_count}, "
        f"flagged={len(flagged_questions)}, verified_mcqs={report['verified_mcqs_available_for_real_exam']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
