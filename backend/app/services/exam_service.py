from __future__ import annotations

import random
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.database.schema_sync import ensure_postgres_mode_constraints
from app.models.entities import Chapter, Exam, ExamQuestion, ExamResult, Question, utcnow
from app.schemas.dto import ExamAutosaveItem


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_remaining_seconds(exam: Exam, now: datetime | None = None) -> int:
    if exam.exam_status != "in_progress":
        return 0
    current = now or utcnow()
    end = _ensure_utc(exam.end_time)
    return max(0, int((end - current).total_seconds()))


def _balanced_sample(questions: list[Any], count: int) -> list[Any]:
    """
    Selects `count` unique questions balanced evenly across chapters (round-robin
    after shuffling inside each chapter and shuffling chapter order).
    """
    if len(questions) < count:
        raise ValueError("Not enough eligible questions")

    by_chapter: dict[str, list[Any]] = defaultdict(list)
    for q in questions:
        by_chapter[q.chapter_id].append(q)

    chapter_keys = list(by_chapter.keys())
    random.shuffle(chapter_keys)
    for ck in chapter_keys:
        random.shuffle(by_chapter[ck])

    selected: list[Any] = []
    idx = 0
    while len(selected) < count and chapter_keys:
        ck = chapter_keys[idx % len(chapter_keys)]
        bucket = by_chapter[ck]
        if bucket:
            selected.append(bucket.pop())
        if not bucket:
            chapter_keys.remove(ck)
            if not chapter_keys:
                break
            idx = idx % len(chapter_keys)
            continue
        idx += 1

    random.shuffle(selected)
    return selected


def get_exam_availability(db: Session, chapter_ids: list[str] | None = None) -> dict[str, Any]:
    stmt = (
        select(Question.id, Question.chapter_id, Question.question_type, Question.correct_answer)
        .join(Chapter, Chapter.id == Question.chapter_id)
        .where(
            Question.is_published.is_(True),
            Question.is_verified.is_(True),
            Chapter.is_published.is_(True),
        )
    )
    if chapter_ids:
        stmt = stmt.where(Question.chapter_id.in_(chapter_ids))

    questions = db.execute(stmt).all()
    mcq_ready = [q for q in questions if q.question_type == "mcq" and q.correct_answer]
    descriptive = [q for q in questions if q.question_type != "mcq"]

    by_type = defaultdict(int)
    for q in questions:
        if q.question_type == "mcq" and not q.correct_answer:
            continue
        by_type[q.question_type] += 1

    total_eligible = len(mcq_ready) + len(descriptive)
    return {
        "mcq_only_count": len(mcq_ready),
        "descriptive_count": len(descriptive),
        "total_mixed_count": total_eligible,
        "by_type": dict(by_type),
        "can_start_100_mcq": len(mcq_ready) >= 100,
        "can_start_150_mcq": len(mcq_ready) >= 150,
        "can_start_100_mixed": total_eligible >= 100,
        "can_start_150_mixed": total_eligible >= 150,
    }


def start_real_exam(
    db: Session,
    user_id: str,
    exam_mode: str,
    chapter_ids: list[str],
    question_count: int | None,
    include_descriptive: bool,
    duration_minutes: int | None,
    exam_title: str | None,
) -> dict[str, Any]:
    stmt = (
        select(Question.id, Question.chapter_id, Question.question_type, Question.correct_answer)
        .join(Chapter, Chapter.id == Question.chapter_id)
        .where(
            Question.is_published.is_(True),
            Question.is_verified.is_(True),
            Chapter.is_published.is_(True),
        )
    )
    if chapter_ids:
        stmt = stmt.where(Question.chapter_id.in_(chapter_ids))

    pool = db.execute(stmt).all()
    if include_descriptive and exam_mode != "all_mcq":
        eligible = [q for q in pool if (q.question_type != "mcq") or bool(q.correct_answer)]
    else:
        eligible = [q for q in pool if q.question_type == "mcq" and bool(q.correct_answer)]

    if exam_mode == "100_q":
        target_count = 100
        default_title = "100-Question Real Exam"
        default_duration_min = 90 if not include_descriptive else 150
    elif exam_mode == "all_mcq":
        target_count = len(eligible)
        default_title = f"All 1-Mark MCQs Exam ({target_count} Questions)"
        default_duration_min = 120
    elif exam_mode == "150_q":
        target_count = 150
        default_title = "150-Question Real Exam"
        default_duration_min = 120 if not include_descriptive else 180
    elif exam_mode == "full_syllabus":
        target_count = len(eligible)
        default_title = "Full Syllabus Real Exam"
        default_duration_min = max(60, min(240, target_count if not include_descriptive else 180))
    elif exam_mode == "chapter_wise":
        target_count = min(question_count, len(eligible)) if question_count else len(eligible)
        default_title = "Chapter-wise Real Exam"
        default_duration_min = max(15, target_count * (1 if not include_descriptive else 2))
    else:
        target_count = question_count or min(50, len(eligible))
        default_title = "Custom Real Exam"
        default_duration_min = max(15, target_count)

    if len(eligible) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No eligible verified questions found to start the examination.",
        )

    if target_count > len(eligible):
        mode_label = "MCQ-only" if not include_descriptive else "Mixed (MCQ + Descriptive)"
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Requested {target_count} questions, but only {len(eligible)} verified eligible "
                f"questions exist in {mode_label} mode. Please enable mixed mode (include descriptive "
                "questions) or choose Full Syllabus / fewer questions."
            ),
        )

    selected_questions = _balanced_sample(eligible, target_count)
    dur_seconds = (duration_minutes or default_duration_min) * 60
    start_ts = utcnow()
    end_ts = start_ts + timedelta(seconds=dur_seconds)
    ensure_postgres_mode_constraints(db.get_bind())

    for attempt in range(2):
        exam = Exam(
            user_id=user_id,
            exam_title=exam_title or default_title,
            exam_mode=exam_mode,
            chapter_ids=chapter_ids,
            include_descriptive=include_descriptive,
            total_questions=len(selected_questions),
            current_question_index=0,
            duration_seconds=dur_seconds,
            start_time=start_ts,
            end_time=end_ts,
            remaining_time=dur_seconds,
            exam_status="in_progress",
            version=1,
        )
        db.add(exam)
        try:
            db.flush()

            for order_idx, q in enumerate(selected_questions):
                db.add(
                    ExamQuestion(
                        exam_id=exam.id,
                        question_id=q.id,
                        question_order=order_idx,
                        is_visited=(order_idx == 0),
                        is_answered=False,
                        is_marked_for_review=False,
                        evaluation_status="pending",
                    )
                )

            db.commit()
            db.refresh(exam)
            return serialize_exam_for_student(db, exam)
        except IntegrityError as exc:
            db.rollback()
            err_msg = str(exc).lower()
            if attempt == 0 and ("check" in err_msg or "exams" in err_msg) and ensure_postgres_mode_constraints(
                db.get_bind(), force=True
            ):
                continue
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Database constraint prevented starting this exam mode. Please run supabase/migrations/003_allow_interactive_and_all_mcq_modes.sql.",
            ) from exc


def _finalize_exam_submission(db: Session, exam: Exam, forced_status: str = "submitted") -> ExamResult:
    """
    Atomic scoring & immutable result snapshot.
    Idempotent: if ExamResult already exists, returns it without double-scoring.
    """
    existing = db.scalar(select(ExamResult).where(ExamResult.exam_id == exam.id))
    if existing:
        return existing

    eqs = db.scalars(
        select(ExamQuestion)
        .options(joinedload(ExamQuestion.question))
        .where(ExamQuestion.exam_id == exam.id)
        .order_by(ExamQuestion.question_order)
    ).all()

    total_marks = 0.0
    obtained_marks = 0.0
    pending_manual_marks = 0.0
    correct_count = 0
    wrong_count = 0
    unanswered_count = 0
    manual_review_count = 0

    ch_stats: dict[str, dict[str, Any]] = {}
    chapters_map = {
        row.id: row
        for row in db.execute(select(Chapter.id, Chapter.chapter_number, Chapter.tamil_title)).all()
    }

    for eq in eqs:
        q = eq.question
        if not q:
            continue
        ch = chapters_map.get(q.chapter_id)
        ch_key = q.chapter_id
        if ch_key not in ch_stats:
            ch_stats[ch_key] = {
                "chapter_id": ch_key,
                "chapter_number": ch.chapter_number if ch else 0,
                "tamil_title": ch.tamil_title if ch else "",
                "total_questions": 0,
                "total_marks": 0.0,
                "obtained_marks": 0.0,
                "correct": 0,
                "wrong": 0,
                "unanswered": 0,
                "manual_review": 0,
            }

        cs = ch_stats[ch_key]
        cs["total_questions"] += 1
        cs["total_marks"] += float(q.marks)
        total_marks += float(q.marks)

        ans = (eq.selected_answer or "").strip()
        if not ans:
            unanswered_count += 1
            cs["unanswered"] += 1
            eq.is_answered = False
            eq.marks_awarded = 0.0
            eq.evaluation_status = "unanswered"
        elif q.question_type == "mcq" and q.correct_answer:
            if ans == q.correct_answer.strip():
                correct_count += 1
                cs["correct"] += 1
                obtained_marks += float(q.marks)
                cs["obtained_marks"] += float(q.marks)
                eq.marks_awarded = float(q.marks)
                eq.evaluation_status = "auto_correct"
            else:
                wrong_count += 1
                cs["wrong"] += 1
                eq.marks_awarded = 0.0
                eq.evaluation_status = "auto_wrong"
        else:
            # Descriptive answers are NEVER auto-marked incorrect!
            manual_review_count += 1
            cs["manual_review"] += 1
            pending_manual_marks += float(q.marks)
            eq.marks_awarded = None
            eq.evaluation_status = "manual_review"

    gradable_marks = total_marks - pending_manual_marks
    percentage = round((obtained_marks / gradable_marks) * 100, 2) if gradable_marks > 0 else 0.0

    chapter_breakdown = sorted(ch_stats.values(), key=lambda x: x["chapter_number"])

    exam.exam_status = forced_status
    exam.remaining_time = 0
    exam.score = obtained_marks
    exam.version = (exam.version or 1) + 1
    exam.updated_at = utcnow()

    result = ExamResult(
        exam_id=exam.id,
        user_id=exam.user_id,
        total_marks=total_marks,
        obtained_marks=obtained_marks,
        pending_manual_marks=pending_manual_marks,
        correct_count=correct_count,
        wrong_count=wrong_count,
        unanswered_count=unanswered_count,
        manual_review_count=manual_review_count,
        percentage=percentage,
        chapter_breakdown=chapter_breakdown,
        submitted_at=utcnow(),
    )
    db.add(result)
    db.commit()
    db.refresh(result)
    return result


def sync_exam_clock_and_expire_if_needed(db: Session, exam: Exam) -> int:
    remaining = compute_remaining_seconds(exam)
    if exam.exam_status == "in_progress":
        exam.remaining_time = remaining
        if remaining <= 0:
            _finalize_exam_submission(db, exam, forced_status="expired")
    return remaining


def serialize_exam_for_student(db: Session, exam: Exam) -> dict[str, Any]:
    """
    STRICTLY omits correct_answer, answer_text, explanation, and marks_awarded
    during an active examination so students cannot peek at answer keys.
    """
    remaining = sync_exam_clock_and_expire_if_needed(db, exam)

    eqs = db.scalars(
        select(ExamQuestion)
        .options(joinedload(ExamQuestion.question))
        .where(ExamQuestion.exam_id == exam.id)
        .order_by(ExamQuestion.question_order)
    ).all()
    chapters_map = {
        row.id: row
        for row in db.execute(select(Chapter.id, Chapter.chapter_number, Chapter.tamil_title)).all()
    }

    items = []
    for eq in eqs:
        q = eq.question
        if not q:
            continue
        ch = chapters_map.get(q.chapter_id)
        items.append({
            "question_id": q.id,
            "question_order": eq.question_order,
            "chapter_id": q.chapter_id,
            "chapter_number": ch.chapter_number if ch else None,
            "chapter_title": ch.tamil_title if ch else "",
            "question_number": q.question_number,
            "question_type": q.question_type,
            "marks": q.marks,
            "question_text": q.question_text,
            "options": q.options,
            "selected_answer": eq.selected_answer,
            "is_visited": eq.is_visited,
            "is_answered": eq.is_answered,
            "is_marked_for_review": eq.is_marked_for_review,
        })

    return {
        "id": exam.id,
        "user_id": exam.user_id,
        "exam_title": exam.exam_title,
        "exam_mode": exam.exam_mode,
        "include_descriptive": exam.include_descriptive,
        "total_questions": exam.total_questions,
        "current_question_index": exam.current_question_index,
        "duration_seconds": exam.duration_seconds,
        "start_time": _ensure_utc(exam.start_time).isoformat(),
        "end_time": _ensure_utc(exam.end_time).isoformat(),
        "server_time": utcnow().isoformat(),
        "remaining_time": remaining,
        "exam_status": exam.exam_status,
        "version": exam.version,
        "questions": items,
    }


def save_single_exam_answer(
    db: Session,
    user_id: str,
    exam_id: str,
    question_id: str,
    selected_answer: str | None,
    is_marked_for_review: bool | None,
    is_visited: bool,
    current_question_index: int | None,
    expected_version: int | None,
) -> dict[str, Any]:
    exam = db.get(Exam, exam_id)
    if not exam or exam.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")

    remaining = sync_exam_clock_and_expire_if_needed(db, exam)
    if exam.exam_status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Exam is no longer active (status: {exam.exam_status}).",
        )

    eq = db.scalar(
        select(ExamQuestion).where(ExamQuestion.exam_id == exam.id, ExamQuestion.question_id == question_id)
    )
    if not eq:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not part of this exam.")

    if selected_answer is not None:
        eq.selected_answer = selected_answer
        eq.is_answered = bool(selected_answer.strip())
    if is_marked_for_review is not None:
        eq.is_marked_for_review = is_marked_for_review
    if is_visited:
        eq.is_visited = True
    eq.updated_at = utcnow()

    if current_question_index is not None and 0 <= current_question_index < exam.total_questions:
        exam.current_question_index = current_question_index

    exam.remaining_time = remaining
    exam.version = (exam.version or 1) + 1
    exam.updated_at = utcnow()
    db.commit()

    return {
        "saved": True,
        "conflict": False,
        "version": exam.version,
        "remaining_time": remaining,
        "server_time": utcnow().isoformat(),
    }


def _apply_exam_items(
    db: Session,
    exam: Exam,
    items: list[ExamAutosaveItem],
    current_question_index: int | None,
) -> tuple[int, bool]:
    """Applies a batch of question updates for an active exam without querying unrelated rows."""
    updated_count = 0
    changed = False

    if items:
        q_ids = [item.question_id for item in items]
        eq_map = {
            eq.question_id: eq
            for eq in db.scalars(
                select(ExamQuestion).where(
                    ExamQuestion.exam_id == exam.id,
                    ExamQuestion.question_id.in_(q_ids),
                )
            ).all()
        }
        now = utcnow()
        for item in items:
            eq = eq_map.get(item.question_id)
            if not eq:
                continue
            if item.selected_answer is not None:
                eq.selected_answer = item.selected_answer
                eq.is_answered = bool(item.selected_answer.strip())
            if item.is_marked_for_review is not None:
                eq.is_marked_for_review = item.is_marked_for_review
            if item.is_visited is not None:
                eq.is_visited = item.is_visited
            eq.updated_at = now
            updated_count += 1
            changed = True

    if (
        current_question_index is not None
        and 0 <= current_question_index < exam.total_questions
        and exam.current_question_index != current_question_index
    ):
        exam.current_question_index = current_question_index
        changed = True

    return updated_count, changed


def autosave_exam(
    db: Session,
    user_id: str,
    exam_id: str,
    current_question_index: int | None,
    items: list[ExamAutosaveItem],
    expected_version: int | None,
) -> dict[str, Any]:
    exam = db.get(Exam, exam_id)
    if not exam or exam.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")

    remaining = sync_exam_clock_and_expire_if_needed(db, exam)
    if exam.exam_status != "in_progress":
        return {
            "saved": False,
            "exam_status": exam.exam_status,
            "remaining_time": 0,
            "version": exam.version,
        }

    updated_count, changed = _apply_exam_items(db, exam, items, current_question_index)

    exam.remaining_time = remaining
    if changed:
        exam.version = (exam.version or 1) + 1
    exam.updated_at = utcnow()
    db.commit()

    return {
        "saved": True,
        "updated_count": updated_count,
        "exam_status": exam.exam_status,
        "remaining_time": remaining,
        "server_time": utcnow().isoformat(),
        "version": exam.version,
    }


def submit_exam(
    db: Session,
    user_id: str,
    exam_id: str,
    items: list[ExamAutosaveItem] | None = None,
    current_question_index: int | None = None,
) -> dict[str, Any]:
    exam = db.get(Exam, exam_id)
    if not exam or exam.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")

    if exam.exam_status == "in_progress" and (items or current_question_index is not None):
        _apply_exam_items(db, exam, items or [], current_question_index)
        db.flush()

    forced = "expired" if (exam.exam_status == "in_progress" and compute_remaining_seconds(exam) <= 0) else (
        exam.exam_status if exam.exam_status in ("submitted", "expired") else "submitted"
    )
    _finalize_exam_submission(db, exam, forced_status=forced)
    return get_exam_result_detail(db, user_id, exam_id)


def get_exam_result_detail(db: Session, user_id: str, exam_id: str, is_admin: bool = False) -> dict[str, Any]:
    exam = db.get(Exam, exam_id)
    if not exam or (exam.user_id != user_id and not is_admin):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")

    if exam.exam_status == "in_progress":
        remaining = sync_exam_clock_and_expire_if_needed(db, exam)
        if exam.exam_status == "in_progress":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Exam is still in progress ({remaining}s remaining). Submit to view results.",
            )

    result = db.scalar(select(ExamResult).where(ExamResult.exam_id == exam.id))
    if not result:
        result = _finalize_exam_submission(db, exam, forced_status=exam.exam_status)

    eqs = db.scalars(
        select(ExamQuestion)
        .options(joinedload(ExamQuestion.question))
        .where(ExamQuestion.exam_id == exam.id)
        .order_by(ExamQuestion.question_order)
    ).all()
    chapters_map = {
        row.id: row
        for row in db.execute(select(Chapter.id, Chapter.chapter_number, Chapter.tamil_title)).all()
    }

    review = []
    for eq in eqs:
        q = eq.question
        if not q:
            continue
        ch = chapters_map.get(q.chapter_id)
        review.append({
            "question_id": q.id,
            "question_order": eq.question_order,
            "chapter_number": ch.chapter_number if ch else None,
            "chapter_title": ch.tamil_title if ch else "",
            "question_number": q.question_number,
            "question_type": q.question_type,
            "marks": q.marks,
            "question_text": q.question_text,
            "options": q.options,
            "selected_answer": eq.selected_answer,
            "correct_answer": q.correct_answer,
            "answer_text": q.answer_text,
            "explanation": q.explanation,
            "marks_awarded": eq.marks_awarded,
            "evaluation_status": eq.evaluation_status,
            "source_page": q.source_page,
        })

    return {
        "exam_id": exam.id,
        "exam_title": exam.exam_title,
        "exam_mode": exam.exam_mode,
        "exam_status": exam.exam_status,
        "total_questions": exam.total_questions,
        "total_marks": result.total_marks,
        "obtained_marks": result.obtained_marks,
        "pending_manual_marks": result.pending_manual_marks,
        "correct_count": result.correct_count,
        "wrong_count": result.wrong_count,
        "unanswered_count": result.unanswered_count,
        "manual_review_count": result.manual_review_count,
        "percentage": result.percentage,
        "chapter_breakdown": result.chapter_breakdown,
        "submitted_at": _ensure_utc(result.submitted_at).isoformat(),
        "questions_review": review,
    }
