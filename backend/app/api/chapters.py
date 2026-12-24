from __future__ import annotations

from collections import defaultdict
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.database.session import get_db
from app.models.entities import Chapter, LearningSession, Profile, Question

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
        select(Question.id, Question.chapter_id, Question.question_type).where(
            Question.is_published.is_(True)
        )
    ).all()
    completed_lists = db.scalars(
        select(LearningSession.completed_questions).where(LearningSession.user_id == user.id)
    ).all()

    completed_q_ids: set[str] = set()
    for comp in completed_lists:
        completed_q_ids.update(comp or [])

    q_by_ch: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for q_id, ch_id, q_type in questions:
        q_by_ch[ch_id].append((q_id, q_type))

    output = []
    for ch in chapters:
        ch_qs = q_by_ch[ch.id]
        by_type = defaultdict(int)
        completed = 0
        for q_id, q_type in ch_qs:
            by_type[q_type] += 1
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
            "completed_questions": completed,
            "remaining_questions": max(0, total - completed),
            "progress_percent": round((completed / total) * 100, 1) if total else 0.0,
            "breakdown": {
                "mcq": by_type["mcq"],
                "very_short": by_type["very_short"],
                "short": by_type["short"],
                "long": by_type["long"],
                "other": by_type["other"],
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
