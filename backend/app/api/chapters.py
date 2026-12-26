from __future__ import annotations

from collections import defaultdict
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.data.easy_notes_2m_3m import get_easy_note_for_question
from app.database.session import get_db
from app.models.entities import Chapter, Exam, LearningSession, Profile, Question, utcnow

router = APIRouter(prefix="/api/chapters", tags=["chapters"])


@router.get("")
def list_chapters(
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chapters = db.scalars(
        select(Chapter).where(Chapter.is_published.is_(True)).order_by(Chapter.display_order)
    ).all()
    questions = db.execute(
        select(
            Question.id,
            Question.chapter_id,
            Question.question_type,
            Question.is_verified,
            Question.correct_answer,
        ).where(Question.is_published.is_(True))
    ).all()
    completed_lists = db.scalars(
        select(LearningSession.completed_questions).where(LearningSession.user_id == user.id)
    ).all()

    completed_q_ids: set[str] = set()
    for comp in completed_lists:
        completed_q_ids.update(comp or [])

    q_by_ch: dict[str, list[tuple[str, str, bool, str | None]]] = defaultdict(list)
    for q_id, ch_id, q_type, is_ver, corr_ans in questions:
        q_by_ch[ch_id].append((q_id, q_type, bool(is_ver), corr_ans))

    output = []
    for ch in chapters:
        ch_qs = q_by_ch[ch.id]
        by_type = defaultdict(int)
        verified_by_type = defaultdict(int)
        verified_total = 0
        completed = 0
        for q_id, q_type, is_ver, corr_ans in ch_qs:
            by_type[q_type] += 1
            if is_ver and (q_type != "mcq" or corr_ans is not None):
                verified_by_type[q_type] += 1
                verified_total += 1
            if q_id in completed_q_ids:
                completed += 1
        total = len(ch_qs)
        output.append({
            "id": ch.id,
            "chapter_number": ch.chapter_number,
            "tamil_title": ch.tamil_title,
            "source_pages": ch.source_pages,
            "display_order": ch.display_order,
            "total_questions": total,
            "verified_total_questions": verified_total,
            "completed_questions": completed,
            "remaining_questions": max(0, verified_total - completed),
            "progress_percent": round((completed / verified_total) * 100, 1) if verified_total else 0.0,
            "breakdown": {
                "mcq": by_type["mcq"],
                "very_short": by_type["very_short"],
                "short": by_type["short"],
                "long": by_type["long"],
                "other": by_type["other"],
            },
            "verified_breakdown": {
                "mcq": verified_by_type["mcq"],
                "very_short": verified_by_type["very_short"],
                "short": verified_by_type["short"],
                "long": verified_by_type["long"],
                "other": verified_by_type["other"],
            },
        })

    return {"chapters": output, "total_chapters": len(output)}


@router.get("/{chapter_id}/questions")
def list_chapter_questions(
    chapter_id: str,
    question_type: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ch = db.get(Chapter, chapter_id)
    if not ch or not ch.is_published:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chapter not found.")

    base_stmt = select(Question).where(
        Question.chapter_id == chapter_id,
        Question.is_published.is_(True),
    )
    if question_type:
        base_stmt = base_stmt.where(Question.question_type == question_type)

    total = db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    rows = db.scalars(
        base_stmt.order_by(Question.source_page.asc(), Question.question_type.asc(), Question.question_number.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "chapter": {
            "id": ch.id,
            "chapter_number": ch.chapter_number,
            "tamil_title": ch.tamil_title,
            "source_pages": ch.source_pages,
        },
        "total": total,
        "page": page,
        "page_size": page_size,
        "questions": [
            {
                "id": q.id,
                "question_number": q.question_number,
                "question_type": q.question_type,
                "marks": q.marks,
                "question_text": q.question_text,
                "options": q.options,
                "source_page": q.source_page,
                "is_verified": q.is_verified,
            }
            for q in rows
        ],
    }


@router.get("/questions-bank")
def list_descriptive_questions_bank(
    question_type: Literal["very_short", "short", "long"] = Query(default="very_short"),
    chapter_id: str | None = Query(default=None),
    search: str = Query(default=""),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Read-only student Questions Bank strictly containing 2M (very_short),
    3M (short), and 5M (long) descriptive questions (never 1M MCQs).
    Protects Real Exam integrity by withholding answers while a timed exam is live.
    """
    if chapter_id:
        ch = db.get(Chapter, chapter_id)
        if not ch or not ch.is_published:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chapter not found.")

    active_exam = db.scalar(
        select(Exam.id)
        .where(
            Exam.user_id == user.id,
            Exam.exam_status == "in_progress",
            Exam.end_time > utcnow(),
        )
        .limit(1)
    )
    answers_locked = active_exam is not None

    stmt = (
        select(Question, Chapter)
        .join(Chapter, Chapter.id == Question.chapter_id)
        .where(
            Question.is_published.is_(True),
            Question.is_verified.is_(True),
            Chapter.is_published.is_(True),
            Question.question_type.in_(["very_short", "short", "long"]),
        )
    )
    if chapter_id:
        stmt = stmt.where(Question.chapter_id == chapter_id)

    all_rows = list(db.execute(stmt).all())
    needle = search.strip().lower()
    if needle:
        all_rows = [
            (q, ch)
            for q, ch in all_rows
            if needle in (q.question_text or "").lower()
            or needle in (ch.tamil_title or "").lower()
            or f"chapter {ch.chapter_number}" in needle
            or str(q.question_number).lower() == needle
            or (
                not answers_locked
                and needle in (q.answer_text or "").lower()
            )
        ]

    counts = {"very_short": 0, "short": 0, "long": 0}
    filtered_rows: list[tuple[Question, Chapter]] = []
    for q, ch in all_rows:
        if q.question_type in counts:
            counts[q.question_type] += 1
        if q.question_type == question_type:
            filtered_rows.append((q, ch))

    def _sort_key(pair: tuple[Question, Chapter]):
        q_item, ch_item = pair
        try:
            qnum = int(str(q_item.question_number).strip())
        except ValueError:
            qnum = 9999
        return (ch_item.display_order, qnum, str(q_item.question_number))

    filtered_rows.sort(key=_sort_key)

    return {
        "question_type": question_type,
        "answers_locked": answers_locked,
        "counts": counts,
        "total": len(filtered_rows),
        "questions": [
            {
                "id": q.id,
                "chapter_id": ch.id,
                "chapter_number": ch.chapter_number,
                "chapter_title": ch.tamil_title,
                "question_number": q.question_number,
                "question_type": q.question_type,
                "marks": q.marks,
                "question_text": q.question_text,
                "answer_text": None if answers_locked else q.answer_text,
                "easy_answer_text": (
                    None
                    if answers_locked or q.question_type == "long"
                    else get_easy_note_for_question(
                        ch.chapter_number,
                        q.question_type,
                        q.question_number,
                    )
                ),
                "source_page": q.source_page,
            }
            for q, ch in filtered_rows
        ],
    }
