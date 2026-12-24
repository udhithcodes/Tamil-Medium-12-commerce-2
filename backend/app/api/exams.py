from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.database.session import get_db
from app.models.entities import Exam, ExamResult, Profile
from app.schemas.dto import ExamAnswerRequest, ExamAutosaveRequest, ExamStartRequest
from app.services.exam_service import (
    autosave_exam,
    get_exam_availability,
    get_exam_result_detail,
    save_single_exam_answer,
    serialize_exam_for_student,
    start_real_exam,
    submit_exam,
    sync_exam_clock_and_expire_if_needed,
)

router = APIRouter(prefix="/api/exams", tags=["exams"])


@router.get("/availability")
def api_exam_availability(
    chapter_ids: str | None = Query(default=None, description="Comma-separated chapter UUIDs"),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ch_list = [c.strip() for c in chapter_ids.split(",") if c.strip()] if chapter_ids else None
    return get_exam_availability(db, ch_list)


@router.get("/active")
def api_active_exam(
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    exams = db.scalars(
        select(Exam)
        .where(Exam.user_id == user.id, Exam.exam_status == "in_progress")
        .order_by(Exam.updated_at.desc())
    ).all()

    active_list = []
    for e in exams:
        remaining = sync_exam_clock_and_expire_if_needed(db, e)
        if e.exam_status == "in_progress":
            active_list.append({
                "exam_id": e.id,
                "exam_title": e.exam_title,
                "exam_mode": e.exam_mode,
                "total_questions": e.total_questions,
                "current_question_index": e.current_question_index,
                "remaining_time": remaining,
                "start_time": e.start_time.isoformat(),
                "end_time": e.end_time.isoformat(),
                "updated_at": e.updated_at.isoformat(),
            })

    return {"has_active_exam": len(active_list) > 0, "active_exams": active_list}


@router.get("/history")
def api_exam_history(
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    exams = db.scalars(
        select(Exam).where(Exam.user_id == user.id).order_by(Exam.created_at.desc())
    ).all()
    results = db.scalars(
        select(ExamResult).where(ExamResult.user_id == user.id)
    ).all()
    res_map = {r.exam_id: r for r in results}

    history = []
    for e in exams:
        if e.exam_status == "in_progress":
            sync_exam_clock_and_expire_if_needed(db, e)
        r = res_map.get(e.id) or db.scalar(select(ExamResult).where(ExamResult.exam_id == e.id))
        history.append({
            "exam_id": e.id,
            "exam_title": e.exam_title,
            "exam_mode": e.exam_mode,
            "exam_status": e.exam_status,
            "total_questions": e.total_questions,
            "duration_seconds": e.duration_seconds,
            "remaining_time": e.remaining_time,
            "start_time": e.start_time.isoformat(),
            "submitted_at": r.submitted_at.isoformat() if r else None,
            "total_marks": r.total_marks if r else None,
            "obtained_marks": r.obtained_marks if r else None,
            "pending_manual_marks": r.pending_manual_marks if r else 0,
            "correct_count": r.correct_count if r else None,
            "wrong_count": r.wrong_count if r else None,
            "unanswered_count": r.unanswered_count if r else None,
            "manual_review_count": r.manual_review_count if r else 0,
            "percentage": r.percentage if r else None,
        })

    return {"exams": history}


@router.post("/start")
def api_start_exam(
    body: ExamStartRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return start_real_exam(
        db=db,
        user_id=user.id,
        exam_mode=body.exam_mode,
        chapter_ids=body.chapter_ids,
        question_count=body.question_count,
        include_descriptive=body.include_descriptive,
        duration_minutes=body.duration_minutes,
        exam_title=body.exam_title,
    )


@router.get("/{exam_id}")
def api_get_exam(
    exam_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    exam = db.get(Exam, exam_id)
    if not exam or exam.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")
    return serialize_exam_for_student(db, exam)


@router.post("/{exam_id}/answer")
def api_save_exam_answer(
    exam_id: str,
    body: ExamAnswerRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return save_single_exam_answer(
        db=db,
        user_id=user.id,
        exam_id=exam_id,
        question_id=body.question_id,
        selected_answer=body.selected_answer,
        is_marked_for_review=body.is_marked_for_review,
        is_visited=body.is_visited,
        current_question_index=body.current_question_index,
        expected_version=body.expected_version,
    )


@router.post("/{exam_id}/autosave")
def api_autosave_exam(
    exam_id: str,
    body: ExamAutosaveRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return autosave_exam(
        db=db,
        user_id=user.id,
        exam_id=exam_id,
        current_question_index=body.current_question_index,
        items=body.items,
        expected_version=body.expected_version,
    )


@router.post("/{exam_id}/submit")
def api_submit_exam(
    exam_id: str,
    body: ExamAutosaveRequest | None = Body(default=None),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return submit_exam(
        db=db,
        user_id=user.id,
        exam_id=exam_id,
        items=body.items if body else None,
        current_question_index=body.current_question_index if body else None,
    )


@router.get("/{exam_id}/result")
def api_get_exam_result(
    exam_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_exam_result_detail(db, user.id, exam_id, is_admin=(user.role == "admin"))
