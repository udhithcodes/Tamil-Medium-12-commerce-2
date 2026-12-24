from __future__ import annotations

import json
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import require_admin
from app.core.config import get_settings
from app.database.session import get_db
from app.models.entities import (
    Chapter,
    Exam,
    ExamQuestion,
    ExamResult,
    ExtractionReport,
    LearningSession,
    Profile,
    Question,
)
from app.schemas.dto import (
    AdminManualGradeRequest,
    AdminQuestionCreate,
    AdminQuestionUpdate,
    AdminVerifyRequest,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _serialize_admin_question(q: Question, ch: Chapter | None) -> dict:
    return {
        "id": q.id,
        "chapter_id": q.chapter_id,
        "chapter_number": ch.chapter_number if ch else None,
        "chapter_title": ch.tamil_title if ch else "",
        "question_number": q.question_number,
        "question_type": q.question_type,
        "marks": q.marks,
        "marks_basis": q.marks_basis,
        "question_text": q.question_text,
        "options": q.options,
        "correct_answer": q.correct_answer,
        "answer_text": q.answer_text,
        "explanation": q.explanation,
        "source_page": q.source_page,
        "is_verified": q.is_verified,
        "needs_review": q.needs_review,
        "review_note": q.review_note,
        "is_published": q.is_published,
        "updated_at": q.updated_at.isoformat() if q.updated_at else None,
    }


@router.get("/overview")
def admin_overview(
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total_chapters = db.scalar(select(func.count(Chapter.id))) or 0
    total_questions = db.scalar(select(func.count(Question.id))) or 0
    verified_questions = db.scalar(select(func.count(Question.id)).where(Question.is_verified.is_(True))) or 0
    published_questions = db.scalar(select(func.count(Question.id)).where(Question.is_published.is_(True))) or 0
    needs_review = db.scalar(select(func.count(Question.id)).where(Question.needs_review.is_(True))) or 0
    total_students = db.scalar(select(func.count(Profile.id)).where(Profile.role == "student")) or 0
    total_exams = db.scalar(select(func.count(Exam.id))) or 0
    pending_manual = db.scalar(
        select(func.count(ExamResult.id)).where(ExamResult.manual_review_count > 0, ExamResult.pending_manual_marks > 0)
    ) or 0

    return {
        "total_chapters": total_chapters,
        "total_questions": total_questions,
        "verified_questions": verified_questions,
        "unverified_questions": total_questions - verified_questions,
        "published_questions": published_questions,
        "flagged_for_review": needs_review,
        "total_students": total_students,
        "total_exams": total_exams,
        "exams_pending_manual_grading": pending_manual,
    }


@router.get("/extraction-report")
def admin_extraction_report(
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    report_path = Path(settings.extraction_report_json)
    if report_path.exists():
        file_report = json.loads(report_path.read_text(encoding="utf-8"))
        return file_report

    rep = db.scalar(select(ExtractionReport).order_by(ExtractionReport.created_at.desc()).limit(1))
    total_q = db.scalar(select(func.count(Question.id))) or 0
    verified_q = db.scalar(select(func.count(Question.id)).where(Question.is_verified.is_(True))) or 0
    flagged_q = db.scalar(select(func.count(Question.id)).where(Question.needs_review.is_(True))) or 0
    verified_mcqs = (
        db.scalar(
            select(func.count(Question.id)).where(
                Question.question_type == "mcq",
                Question.is_verified.is_(True),
                Question.correct_answer.is_not(None),
            )
        )
        or 0
    )
    total_ch = db.scalar(select(func.count(Chapter.id))) or 0
    if not rep and total_q == 0:
        raise HTTPException(status_code=404, detail="Extraction report not found.")
    return {
        "source_document": rep.source_document if rep else "12th Commerce New Study Materials TM 2026–2027",
        "total_pages": rep.total_pages if rep else 73,
        "content_pages_covered": "2-73",
        "total_chapters": total_ch,
        "total_questions": total_q,
        "verified_questions": verified_q,
        "unverified_questions": total_q - verified_q,
        "flagged_for_review": flagged_q,
        "verified_mcqs_available_for_real_exam": verified_mcqs,
        "breakdown_by_type": rep.breakdown_by_type if rep else {},
        "notes": [rep.report_notes] if (rep and rep.report_notes) else [],
    }


@router.get("/questions")
def admin_list_questions(
    chapter_id: str | None = Query(default=None),
    question_type: str | None = Query(default=None),
    is_verified: bool | None = Query(default=None),
    needs_review: bool | None = Query(default=None),
    is_published: bool | None = Query(default=None),
    search: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    stmt = select(Question).join(Chapter, Chapter.id == Question.chapter_id)
    if chapter_id:
        stmt = stmt.where(Question.chapter_id == chapter_id)
    if question_type:
        stmt = stmt.where(Question.question_type == question_type)
    if is_verified is not None:
        stmt = stmt.where(Question.is_verified.is_(is_verified))
    if needs_review is not None:
        stmt = stmt.where(Question.needs_review.is_(needs_review))
    if is_published is not None:
        stmt = stmt.where(Question.is_published.is_(is_published))
    if search and search.strip():
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Question.question_text.ilike(like), Question.answer_text.ilike(like)))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(Chapter.display_order.asc(), Question.source_page.asc(), Question.question_type.asc(), Question.question_number.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    ch_map = {ch.id: ch for ch in db.scalars(select(Chapter)).all()}

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "questions": [_serialize_admin_question(q, ch_map.get(q.chapter_id)) for q in rows],
    }


@router.post("/questions", status_code=status.HTTP_201_CREATED)
def admin_create_question(
    body: AdminQuestionCreate,
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ch = db.get(Chapter, body.chapter_id)
    if not ch:
        raise HTTPException(status_code=404, detail="Chapter not found.")

    q = Question(
        chapter_id=body.chapter_id,
        question_number=body.question_number,
        question_type=body.question_type,
        marks=body.marks,
        marks_basis="ADMIN_DEFINED",
        question_text=body.question_text,
        options=body.options,
        correct_answer=body.correct_answer,
        answer_text=body.answer_text,
        explanation=body.explanation,
        source_page=body.source_page,
        is_verified=body.is_verified,
        needs_review=body.needs_review,
        review_note=body.review_note,
        is_published=body.is_published,
    )
    db.add(q)
    db.commit()
    db.refresh(q)
    return _serialize_admin_question(q, ch)


@router.put("/questions/{question_id}")
def admin_update_question(
    question_id: str,
    body: AdminQuestionUpdate,
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(status_code=404, detail="Question not found.")

    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(q, field, value)

    db.commit()
    db.refresh(q)
    ch = db.get(Chapter, q.chapter_id)
    return _serialize_admin_question(q, ch)


@router.delete("/questions/{question_id}")
def admin_delete_question(
    question_id: str,
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(status_code=404, detail="Question not found.")
    db.delete(q)
    db.commit()
    return {"deleted": True, "id": question_id}


@router.post("/questions/{question_id}/verify")
def admin_verify_question(
    question_id: str,
    body: AdminVerifyRequest,
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(status_code=404, detail="Question not found.")

    q.is_verified = body.is_verified
    q.needs_review = body.needs_review
    if body.is_published is not None:
        q.is_published = body.is_published
    if body.review_note is not None:
        q.review_note = body.review_note
    if body.correct_answer is not None:
        q.correct_answer = body.correct_answer
    if body.answer_text is not None:
        q.answer_text = body.answer_text
    if body.marks is not None:
        q.marks = body.marks

    db.commit()
    db.refresh(q)
    ch = db.get(Chapter, q.chapter_id)
    return _serialize_admin_question(q, ch)


@router.get("/students")
def admin_students_progress(
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    students = db.scalars(
        select(Profile).where(Profile.role == "student").order_by(Profile.created_at.desc())
    ).all()
    total_q = db.scalar(select(func.count(Question.id)).where(Question.is_published.is_(True))) or 0

    output = []
    for st in students:
        sessions = db.scalars(select(LearningSession).where(LearningSession.user_id == st.id)).all()
        completed_ids = {qid for s in sessions for qid in (s.completed_questions or [])}
        results = db.scalars(
            select(ExamResult).where(ExamResult.user_id == st.id).order_by(ExamResult.submitted_at.desc())
        ).all()
        output.append({
            "id": st.id,
            "full_name": st.full_name,
            "email": st.email,
            "avatar_url": st.avatar_url,
            "completed_questions": len(completed_ids),
            "total_questions": total_q,
            "learning_percentage": round((len(completed_ids) / total_q) * 100, 1) if total_q else 0.0,
            "exams_taken": len(results),
            "latest_exam_percentage": results[0].percentage if results else None,
            "exams": [
                {
                    "exam_id": r.exam_id,
                    "obtained_marks": r.obtained_marks,
                    "total_marks": r.total_marks,
                    "pending_manual_marks": r.pending_manual_marks,
                    "percentage": r.percentage,
                    "submitted_at": r.submitted_at.isoformat(),
                }
                for r in results[:5]
            ],
        })
    return {"students": output}


@router.post("/exams/{exam_id}/grade")
def admin_grade_descriptive_exam(
    exam_id: str,
    body: AdminManualGradeRequest,
    admin: Profile = Depends(require_admin),
    db: Session = Depends(get_db),
):
    exam = db.get(Exam, exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found.")
    result = db.scalar(select(ExamResult).where(ExamResult.exam_id == exam_id))
    if not result:
        raise HTTPException(status_code=400, detail="Exam has not been submitted yet.")

    eqs = db.scalars(select(ExamQuestion).where(ExamQuestion.exam_id == exam_id)).all()
    eq_map = {eq.question_id: eq for eq in eqs}
    for item in body.items:
        eq = eq_map.get(item.question_id)
        if not eq:
            continue
        q = db.get(Question, item.question_id)
        if not q:
            continue
        awarded = min(float(item.marks_awarded), float(q.marks))
        eq.marks_awarded = awarded
        eq.evaluation_status = "auto_correct" if awarded >= float(q.marks) else "manual_graded"

    # Recompute result totals
    obtained = 0.0
    pending = 0.0
    manual_left = 0
    for eq in eqs:
        q = db.get(Question, eq.question_id)
        if not q:
            continue
        if eq.evaluation_status == "manual_review":
            pending += float(q.marks)
            manual_left += 1
        elif eq.marks_awarded is not None:
            obtained += float(eq.marks_awarded)

    gradable = result.total_marks - pending
    result.obtained_marks = obtained
    result.pending_manual_marks = pending
    result.manual_review_count = manual_left
    result.percentage = round((obtained / gradable) * 100, 2) if gradable > 0 else 0.0
    exam.score = obtained
    db.commit()
    db.refresh(result)

    return {
        "exam_id": exam_id,
        "obtained_marks": result.obtained_marks,
        "pending_manual_marks": result.pending_manual_marks,
        "percentage": result.percentage,
    }
