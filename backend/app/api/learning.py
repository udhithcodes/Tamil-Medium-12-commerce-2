from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.database.session import get_db
from app.models.entities import Chapter, LearningAttempt, LearningSession, Profile, Question
from app.schemas.dto import LearningAnswerRequest, LearningRetryRequest, LearningStartRequest
from app.services.learning_service import (
    get_learning_session_result,
    serialize_session_state,
    start_learning_session,
    submit_learning_answer,
)

router = APIRouter(prefix="/api/learning", tags=["learning"])


@router.post("/start")
def api_start_learning(
    body: LearningStartRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return start_learning_session(
        db=db,
        user_id=user.id,
        chapter_id=body.chapter_id,
        chapter_ids=body.chapter_ids,
        question_types=body.question_types,
        mode=body.mode,
        restart=body.restart,
    )


@router.get("/resume")
def api_resume_learning(
    session_id: str | None = Query(default=None),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if session_id:
        sess = db.get(LearningSession, session_id)
        if not sess or sess.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")
        return serialize_session_state(db, sess)

    sessions = db.scalars(
        select(LearningSession)
        .where(
            LearningSession.user_id == user.id,
            LearningSession.session_status == "in_progress",
        )
        .order_by(LearningSession.updated_at.desc())
    ).all()

    return {
        "has_unfinished": len(sessions) > 0,
        "sessions": [serialize_session_state(db, s) for s in sessions],
    }


@router.get("/reveal/{session_id}/{question_id}")
def api_reveal_learning_answer(
    session_id: str,
    question_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Returns source answer strictly for descriptive questions inside an active
    Learning Exam session (so students can self-assess against the exact PDF notes).
    """
    sess = db.get(LearningSession, session_id)
    if not sess or sess.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")
    if question_id not in (sess.question_order or []):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Question not in this learning session.")
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")
    if q.question_type == "mcq" and q.correct_answer is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Submit your MCQ answer to view feedback.",
        )
    return {
        "question_id": q.id,
        "answer_text": q.answer_text,
        "explanation": q.explanation,
        "source_page": q.source_page,
    }


@router.post("/answer")
def api_submit_learning_answer(
    body: LearningAnswerRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return submit_learning_answer(
        db=db,
        user_id=user.id,
        session_id=body.session_id,
        question_id=body.question_id,
        selected_answer=body.selected_answer,
        self_assessed_correct=body.self_assessed_correct,
        expected_version=body.expected_version,
    )


@router.post("/retry")
def api_retry_learning(
    body: LearningRetryRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if body.session_id:
        sess = db.get(LearningSession, body.session_id)
        if not sess or sess.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")
        return serialize_session_state(db, sess)

    chapter_ids = [body.chapter_id] if body.chapter_id else []
    return start_learning_session(
        db=db,
        user_id=user.id,
        chapter_id=body.chapter_id,
        chapter_ids=chapter_ids,
        question_types=["mcq", "very_short", "short", "long"],
        mode="incorrect_only",
        restart=True,
    )


@router.get("/sessions/{session_id}/result")
def api_learning_session_result(
    session_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_learning_session_result(db, user.id, session_id)


@router.get("/progress")
def api_learning_progress(
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chapters = db.scalars(
        select(Chapter).where(Chapter.is_published.is_(True)).order_by(Chapter.display_order)
    ).all()
    questions = db.scalars(select(Question).where(Question.is_published.is_(True))).all()
    sessions = db.scalars(
        select(LearningSession)
        .where(LearningSession.user_id == user.id)
        .order_by(LearningSession.updated_at.desc())
    ).all()
    wrong_attempts = db.scalars(
        select(LearningAttempt).where(
            LearningAttempt.user_id == user.id,
            LearningAttempt.is_correct.is_(False),
        )
    ).all()

    completed_ids = {qid for s in sessions for qid in (s.completed_questions or [])}
    wrong_ids = {a.question_id for a in wrong_attempts}
    unresolved_wrong_ids = wrong_ids - completed_ids

    by_chapter = []
    for ch in chapters:
        ch_qs = [q for q in questions if q.chapter_id == ch.id]
        done = sum(1 for q in ch_qs if q.id in completed_ids)
        total = len(ch_qs)
        by_chapter.append({
            "chapter_id": ch.id,
            "chapter_number": ch.chapter_number,
            "tamil_title": ch.tamil_title,
            "total_questions": total,
            "completed_questions": done,
            "remaining_questions": max(0, total - done),
            "progress_percent": round((done / total) * 100, 1) if total else 0.0,
        })

    return {
        "total_questions": len(questions),
        "completed_questions": len(completed_ids),
        "overall_percent": round((len(completed_ids) / len(questions)) * 100, 1) if questions else 0.0,
        "total_incorrect_ever": len(wrong_ids),
        "unresolved_incorrect_count": len(unresolved_wrong_ids),
        "active_sessions_count": sum(1 for s in sessions if s.session_status == "in_progress"),
        "completed_sessions_count": sum(1 for s in sessions if s.session_status == "completed"),
        "chapters": by_chapter,
    }
