from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.database.session import get_db
from app.models.entities import (
    Chapter,
    Exam,
    ExamResult,
    LearningAttempt,
    LearningSession,
    Profile,
    Question,
)
from app.schemas.dto import ProfileSyncRequest
from app.services.learning_service import build_learning_session_summary

router = APIRouter(prefix="/api/profile", tags=["profile"])


@router.get("")
def get_profile(user: Profile = Depends(get_current_user)):
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "avatar_url": user.avatar_url,
        "role": user.role,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


@router.post("/sync")
def sync_profile(
    body: ProfileSyncRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if body.full_name is not None and body.full_name.strip():
        user.full_name = body.full_name.strip()
    if body.avatar_url is not None:
        user.avatar_url = body.avatar_url
    db.commit()
    db.refresh(user)
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "avatar_url": user.avatar_url,
        "role": user.role,
    }


@router.get("/progress")
def get_profile_progress(
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chapters = db.execute(
        select(Chapter.id, Chapter.chapter_number, Chapter.tamil_title)
        .where(Chapter.is_published.is_(True))
        .order_by(Chapter.display_order)
    ).all()
    published_questions = db.execute(
        select(Question.id, Question.chapter_id).where(
            Question.is_published.is_(True),
            Question.is_verified.is_(True),
            or_(
                Question.question_type != "mcq",
                Question.correct_answer.is_not(None),
            ),
        )
    ).all()

    total_chapters = len(chapters)
    total_questions = len(published_questions)

    sessions = db.execute(
        select(
            LearningSession.id,
            LearningSession.completed_questions,
            LearningSession.question_order,
            LearningSession.session_status,
            LearningSession.updated_at,
        )
        .where(LearningSession.user_id == user.id)
        .order_by(LearningSession.updated_at.desc())
    ).all()
    attempt_flags = db.scalars(
        select(LearningAttempt.is_correct).where(LearningAttempt.user_id == user.id)
    ).all()

    completed_q_ids: set[str] = set()
    for s in sessions:
        completed_q_ids.update(s.completed_questions or [])

    correct_attempts = sum(1 for ok in attempt_flags if ok is True)
    wrong_attempts = sum(1 for ok in attempt_flags if ok is False)
    total_answered = len(attempt_flags)

    overall_learning_pct = (
        round((len(completed_q_ids) / total_questions) * 100, 1) if total_questions else 0.0
    )

    q_by_chapter: dict[str, list[str]] = {ch.id: [] for ch in chapters}
    for q_id, ch_id in published_questions:
        if ch_id in q_by_chapter:
            q_by_chapter[ch_id].append(q_id)

    chapter_progress = []
    for ch in chapters:
        ch_q_ids = q_by_chapter[ch.id]
        ch_total = len(ch_q_ids)
        ch_done = sum(1 for qid in ch_q_ids if qid in completed_q_ids)
        pct = round((ch_done / ch_total) * 100, 1) if ch_total else 0.0
        chapter_progress.append({
            "chapter_id": ch.id,
            "chapter_number": ch.chapter_number,
            "tamil_title": ch.tamil_title,
            "total_questions": ch_total,
            "completed_questions": ch_done,
            "remaining_questions": max(0, ch_total - ch_done),
            "progress_percent": pct,
        })

    exams = db.execute(
        select(Exam.id, Exam.exam_title, Exam.exam_status, Exam.updated_at)
        .where(Exam.user_id == user.id)
        .order_by(Exam.created_at.desc())
    ).all()
    results = db.execute(
        select(
            ExamResult.exam_id,
            ExamResult.obtained_marks,
            ExamResult.total_marks,
            ExamResult.percentage,
            ExamResult.submitted_at,
        )
        .where(ExamResult.user_id == user.id)
        .order_by(ExamResult.submitted_at.desc())
    ).all()
    results_map = {r.exam_id: r for r in results}

    recent_activity = []
    for s in sessions[:3]:
        recent_activity.append({
            "type": "learning",
            "id": s.id,
            "title": "Learning Practice Session",
            "status": s.session_status,
            "completed": len(s.completed_questions or []),
            "total": len(s.question_order or []),
            "timestamp": s.updated_at.isoformat() if s.updated_at else None,
        })
    for e in exams[:3]:
        r = results_map.get(e.id)
        recent_activity.append({
            "type": "exam",
            "id": e.id,
            "title": e.exam_title,
            "status": e.exam_status,
            "score": r.obtained_marks if r else None,
            "total_marks": r.total_marks if r else None,
            "percentage": r.percentage if r else None,
            "timestamp": (r.submitted_at if r else e.updated_at).isoformat(),
        })
    recent_activity.sort(key=lambda x: x["timestamp"] or "", reverse=True)

    active_exam = next((e for e in exams if e.exam_status == "in_progress"), None)
    unfinished_learning = [s for s in sessions if s.session_status == "in_progress"]
    active_learning = unfinished_learning[0] if unfinished_learning else None
    active_learning_summary = None
    if active_learning is not None:
        active_learning_row = db.get(LearningSession, active_learning.id)
        if active_learning_row is not None:
            active_learning_summary = build_learning_session_summary(db, active_learning_row)

    return {
        "total_chapters": total_chapters,
        "total_questions": total_questions,
        "completed_unique_questions": len(completed_q_ids),
        "remaining_questions": max(0, total_questions - len(completed_q_ids)),
        "total_answered_attempts": total_answered,
        "correct_answers": correct_attempts,
        "wrong_answers": wrong_attempts,
        "overall_learning_percentage": overall_learning_pct,
        "total_exams_taken": len(results),
        "average_exam_percentage": (
            round(sum(r.percentage for r in results) / len(results), 1) if results else 0.0
        ),
        "has_active_exam": active_exam is not None,
        "active_exam_id": active_exam.id if active_exam else None,
        "active_exam_title": active_exam.exam_title if active_exam else None,
        "has_active_learning": active_learning is not None,
        "active_learning_id": active_learning.id if active_learning else None,
        "unfinished_learning_count": len(unfinished_learning),
        "active_learning_summary": active_learning_summary,
        "chapter_progress": chapter_progress,
        "recent_activity": recent_activity[:6],
    }
