from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.entities import (
    Chapter,
    Exam,
    ExamResult,
    LearningAttempt,
    LearningSession,
    Profile,
    Question,
    utcnow,
)
from app.services.exam_service import _ensure_utc, compute_remaining_seconds
from app.services.learning_service import build_learning_session_summary

TRACKED_QUESTION_TYPES = ("mcq", "very_short", "short", "long")


def _load_published_catalog(db: Session) -> dict[str, Any]:
    """Load published chapters and questions once per analytics request."""
    chapters = db.scalars(
        select(Chapter)
        .where(Chapter.is_published.is_(True))
        .order_by(Chapter.display_order)
    ).all()
    q_rows = db.execute(
        select(Question.id, Question.chapter_id, Question.question_type).where(
            Question.is_published.is_(True)
        )
    ).all()

    published_q_ids: set[str] = set()
    q_type_by_id: dict[str, str] = {}
    q_chapter_by_id: dict[str, str] = {}
    total_by_type: dict[str, int] = {qt: 0 for qt in TRACKED_QUESTION_TYPES}
    q_ids_by_chapter: dict[str, list[str]] = {ch.id: [] for ch in chapters}

    for q_id, ch_id, q_type in q_rows:
        published_q_ids.add(q_id)
        q_type_by_id[q_id] = q_type
        q_chapter_by_id[q_id] = ch_id
        if q_type in total_by_type:
            total_by_type[q_type] += 1
        if ch_id in q_ids_by_chapter:
            q_ids_by_chapter[ch_id].append(q_id)

    return {
        "chapters": chapters,
        "published_q_ids": published_q_ids,
        "q_type_by_id": q_type_by_id,
        "q_chapter_by_id": q_chapter_by_id,
        "total_by_type": total_by_type,
        "q_ids_by_chapter": q_ids_by_chapter,
        "total_questions": len(published_q_ids),
    }


def _aggregate_attempt_stats(db: Session, student_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Aggregate LearningAttempt metrics per student in a single SQL GROUP BY query."""
    if not student_ids:
        return {}

    rows = db.execute(
        select(
            LearningAttempt.user_id.label("user_id"),
            func.count(LearningAttempt.id).label("total_attempts"),
            func.sum(case((LearningAttempt.is_correct.is_(True), 1), else_=0)).label("correct_attempts"),
            func.sum(case((LearningAttempt.is_correct.is_(False), 1), else_=0)).label("wrong_attempts"),
            func.sum(
                case(
                    ((LearningAttempt.attempt_number == 1) & (LearningAttempt.is_correct.is_(True)), 1),
                    else_=0,
                )
            ).label("first_correct"),
            func.sum(
                case(
                    ((LearningAttempt.attempt_number == 1) & (LearningAttempt.is_correct.is_not(None)), 1),
                    else_=0,
                )
            ).label("first_evaluated"),
            func.max(LearningAttempt.attempted_at).label("last_attempt_at"),
        )
        .where(LearningAttempt.user_id.in_(student_ids))
        .group_by(LearningAttempt.user_id)
    ).all()

    return {
        row.user_id: {
            "total_attempts": int(row.total_attempts or 0),
            "correct_attempts": int(row.correct_attempts or 0),
            "wrong_attempts": int(row.wrong_attempts or 0),
            "first_correct": int(row.first_correct or 0),
            "first_evaluated": int(row.first_evaluated or 0),
            "last_attempt_at": row.last_attempt_at,
        }
        for row in rows
    }


def _build_student_summary(
    student: Profile,
    catalog: dict[str, Any],
    sessions: list[LearningSession],
    attempt_stat: dict[str, Any],
    exams: list[Exam],
    results: list[ExamResult],
) -> dict[str, Any]:
    """Compute unified student progress, learning accuracy, and exam analytics."""
    published_q_ids: set[str] = catalog["published_q_ids"]
    q_type_by_id: dict[str, str] = catalog["q_type_by_id"]
    total_by_type: dict[str, int] = catalog["total_by_type"]
    q_ids_by_chapter: dict[str, list[str]] = catalog["q_ids_by_chapter"]
    total_q: int = catalog["total_questions"]

    completed_ids = {
        qid
        for s in sessions
        for qid in (s.completed_questions or [])
        if qid in published_q_ids
    }

    completed_by_type: dict[str, int] = {qt: 0 for qt in TRACKED_QUESTION_TYPES}
    for qid in completed_ids:
        qt = q_type_by_id.get(qid)
        if qt in completed_by_type:
            completed_by_type[qt] += 1

    category_progress = {
        qt: {
            "completed": completed_by_type[qt],
            "total": total_by_type[qt],
            "percentage": round((completed_by_type[qt] / total_by_type[qt]) * 100, 1)
            if total_by_type[qt]
            else 0.0,
        }
        for qt in TRACKED_QUESTION_TYPES
    }

    chapters_started = 0
    chapters_completed = 0
    for ch_q_ids in q_ids_by_chapter.values():
        if not ch_q_ids:
            continue
        done_in_ch = sum(1 for qid in ch_q_ids if qid in completed_ids)
        if done_in_ch > 0:
            chapters_started += 1
        if done_in_ch >= len(ch_q_ids):
            chapters_completed += 1

    sessions_completed = sum(1 for s in sessions if s.session_status == "completed")
    sessions_in_progress = sum(1 for s in sessions if s.session_status == "in_progress")
    retry_queue_pending = sum(
        len(s.retry_queue or [])
        for s in sessions
        if s.session_status == "in_progress"
    )

    total_attempts = attempt_stat.get("total_attempts", 0)
    correct_attempts = attempt_stat.get("correct_attempts", 0)
    wrong_attempts = attempt_stat.get("wrong_attempts", 0)
    evaluated_attempts = correct_attempts + wrong_attempts
    learning_accuracy = (
        round((correct_attempts / evaluated_attempts) * 100, 1) if evaluated_attempts > 0 else None
    )
    first_evaluated = attempt_stat.get("first_evaluated", 0)
    first_accuracy = (
        round((attempt_stat.get("first_correct", 0) / first_evaluated) * 100, 1)
        if first_evaluated > 0
        else None
    )

    exam_by_id = {ex.id: ex for ex in exams}
    exams_in_progress = sum(1 for ex in exams if ex.exam_status == "in_progress")
    exams_expired = sum(1 for ex in exams if ex.exam_status == "expired")
    pending_manual_exams = sum(
        1 for r in results if (r.manual_review_count or 0) > 0 and (r.pending_manual_marks or 0) > 0
    )

    latest_result = results[0] if results else None
    latest_exam = exam_by_id.get(latest_result.exam_id) if latest_result else None
    best_exam_pct = max((r.percentage for r in results), default=None)
    avg_exam_pct = (
        round(sum(r.percentage for r in results) / len(results), 1) if results else None
    )

    activity_timestamps: list[datetime] = []
    if attempt_stat.get("last_attempt_at"):
        activity_timestamps.append(_ensure_utc(attempt_stat["last_attempt_at"]))
    for s in sessions:
        if s.updated_at:
            activity_timestamps.append(_ensure_utc(s.updated_at))
    for ex in exams:
        if ex.updated_at:
            activity_timestamps.append(_ensure_utc(ex.updated_at))
    for r in results:
        if r.submitted_at:
            activity_timestamps.append(_ensure_utc(r.submitted_at))
    last_activity_dt = max(activity_timestamps) if activity_timestamps else None

    recent_exams_payload = []
    for r in results[:5]:
        ex = exam_by_id.get(r.exam_id)
        recent_exams_payload.append({
            "exam_id": r.exam_id,
            "exam_title": ex.exam_title if ex else "Real Examination",
            "exam_mode": ex.exam_mode if ex else "custom",
            "exam_status": ex.exam_status if ex else "submitted",
            "total_questions": ex.total_questions if ex else (r.correct_count + r.wrong_count + r.unanswered_count),
            "obtained_marks": r.obtained_marks,
            "total_marks": r.total_marks,
            "pending_manual_marks": r.pending_manual_marks,
            "correct_count": r.correct_count,
            "wrong_count": r.wrong_count,
            "unanswered_count": r.unanswered_count,
            "manual_review_count": r.manual_review_count,
            "percentage": r.percentage,
            "submitted_at": _ensure_utc(r.submitted_at).isoformat(),
        })

    return {
        "id": student.id,
        "full_name": student.full_name,
        "email": student.email,
        "avatar_url": student.avatar_url,
        "joined_at": _ensure_utc(student.created_at).isoformat() if student.created_at else None,
        "last_active_at": last_activity_dt.isoformat() if last_activity_dt else None,
        "completed_questions": len(completed_ids),
        "total_questions": total_q,
        "learning_percentage": round((len(completed_ids) / total_q) * 100, 1) if total_q else 0.0,
        "category_progress": category_progress,
        "chapters_started": chapters_started,
        "chapters_completed": chapters_completed,
        "total_chapters": len(catalog["chapters"]),
        "learning_sessions_total": len(sessions),
        "learning_sessions_completed": sessions_completed,
        "learning_sessions_in_progress": sessions_in_progress,
        "retry_queue_pending": retry_queue_pending,
        "total_learning_attempts": total_attempts,
        "correct_learning_attempts": correct_attempts,
        "wrong_learning_attempts": wrong_attempts,
        "learning_accuracy_percentage": learning_accuracy,
        "first_attempt_accuracy_percentage": first_accuracy,
        "exams_started": len(exams),
        "exams_completed": len(results),
        "exams_in_progress": exams_in_progress,
        "exams_expired": exams_expired,
        "exams_taken": len(results),
        "latest_exam_percentage": latest_result.percentage if latest_result else None,
        "latest_exam_title": latest_exam.exam_title if latest_exam else None,
        "latest_exam_at": _ensure_utc(latest_result.submitted_at).isoformat() if latest_result else None,
        "best_exam_percentage": best_exam_pct,
        "average_exam_percentage": avg_exam_pct,
        "pending_manual_exams": pending_manual_exams,
        "exams": recent_exams_payload,
    }


def build_admin_overview(db: Session) -> dict[str, Any]:
    """Return platform-wide content verification and student engagement metrics."""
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

    completed_exams = db.scalar(select(func.count(ExamResult.id))) or 0
    in_progress_exams = db.scalar(select(func.count(Exam.id)).where(Exam.exam_status == "in_progress")) or 0

    student_ids = db.scalars(select(Profile.id).where(Profile.role == "student")).all()
    student_exams_started = 0
    student_exams_completed = 0
    student_avg_score: float | None = None
    total_learning_attempts = 0
    learning_accuracy: float | None = None
    active_students_7d = 0

    if student_ids:
        student_exams_started = db.scalar(
            select(func.count(Exam.id)).where(Exam.user_id.in_(student_ids))
        ) or 0
        res_agg = db.execute(
            select(
                func.count(ExamResult.id).label("cnt"),
                func.avg(ExamResult.percentage).label("avg_pct"),
            ).where(ExamResult.user_id.in_(student_ids))
        ).one()
        student_exams_completed = int(res_agg.cnt or 0)
        if res_agg.avg_pct is not None and student_exams_completed > 0:
            student_avg_score = round(float(res_agg.avg_pct), 1)

        att_agg = db.execute(
            select(
                func.count(LearningAttempt.id).label("total"),
                func.sum(case((LearningAttempt.is_correct.is_(True), 1), else_=0)).label("correct"),
                func.sum(case((LearningAttempt.is_correct.is_(False), 1), else_=0)).label("wrong"),
            ).where(LearningAttempt.user_id.in_(student_ids))
        ).one()
        total_learning_attempts = int(att_agg.total or 0)
        evaluated = int(att_agg.correct or 0) + int(att_agg.wrong or 0)
        if evaluated > 0:
            learning_accuracy = round((int(att_agg.correct or 0) / evaluated) * 100, 1)

        cutoff = utcnow() - timedelta(days=7)
        active_set: set[str] = set()
        active_set.update(
            db.scalars(
                select(LearningAttempt.user_id)
                .where(LearningAttempt.user_id.in_(student_ids), LearningAttempt.attempted_at >= cutoff)
                .distinct()
            ).all()
        )
        active_set.update(
            db.scalars(
                select(LearningSession.user_id)
                .where(LearningSession.user_id.in_(student_ids), LearningSession.updated_at >= cutoff)
                .distinct()
            ).all()
        )
        active_set.update(
            db.scalars(
                select(Exam.user_id)
                .where(Exam.user_id.in_(student_ids), Exam.updated_at >= cutoff)
                .distinct()
            ).all()
        )
        active_students_7d = len(active_set)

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
        "completed_exams": completed_exams,
        "in_progress_exams": in_progress_exams,
        "student_exams_started": student_exams_started,
        "student_exams_completed": student_exams_completed,
        "average_exam_score": student_avg_score,
        "total_learning_attempts": total_learning_attempts,
        "learning_accuracy_percentage": learning_accuracy,
        "active_students_7d": active_students_7d,
    }


def build_students_progress_list(db: Session) -> list[dict[str, Any]]:
    """Return bulk-loaded progress summaries for every registered student."""
    students = db.scalars(
        select(Profile).where(Profile.role == "student").order_by(Profile.created_at.desc())
    ).all()
    if not students:
        return []

    catalog = _load_published_catalog(db)
    student_ids = [st.id for st in students]

    sessions_by_user: dict[str, list[LearningSession]] = defaultdict(list)
    for s in db.scalars(
        select(LearningSession)
        .where(LearningSession.user_id.in_(student_ids))
        .order_by(LearningSession.updated_at.desc())
    ).all():
        sessions_by_user[s.user_id].append(s)

    attempt_stats = _aggregate_attempt_stats(db, student_ids)

    exams_by_user: dict[str, list[Exam]] = defaultdict(list)
    for ex in db.scalars(
        select(Exam).where(Exam.user_id.in_(student_ids)).order_by(Exam.created_at.desc())
    ).all():
        exams_by_user[ex.user_id].append(ex)

    results_by_user: dict[str, list[ExamResult]] = defaultdict(list)
    for res in db.scalars(
        select(ExamResult)
        .where(ExamResult.user_id.in_(student_ids))
        .order_by(ExamResult.submitted_at.desc())
    ).all():
        results_by_user[res.user_id].append(res)

    return [
        _build_student_summary(
            student=st,
            catalog=catalog,
            sessions=sessions_by_user[st.id],
            attempt_stat=attempt_stats.get(st.id, {}),
            exams=exams_by_user[st.id],
            results=results_by_user[st.id],
        )
        for st in students
    ]


def build_student_detail(db: Session, student_id: str) -> dict[str, Any]:
    """Return a complete progress, exam attendance, and chapter dossier for one student."""
    student = db.get(Profile, student_id)
    if not student or student.role != "student":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found.")

    catalog = _load_published_catalog(db)
    sessions = db.scalars(
        select(LearningSession)
        .where(LearningSession.user_id == student.id)
        .order_by(LearningSession.updated_at.desc())
    ).all()
    attempt_stats = _aggregate_attempt_stats(db, [student.id])
    exams = db.scalars(
        select(Exam).where(Exam.user_id == student.id).order_by(Exam.created_at.desc())
    ).all()
    results = db.scalars(
        select(ExamResult).where(ExamResult.user_id == student.id).order_by(ExamResult.submitted_at.desc())
    ).all()

    summary = _build_student_summary(
        student=student,
        catalog=catalog,
        sessions=sessions,
        attempt_stat=attempt_stats.get(student.id, {}),
        exams=exams,
        results=results,
    )

    result_by_exam_id = {r.exam_id: r for r in results}
    now = utcnow()
    real_exams: list[dict[str, Any]] = []
    exam_ch_agg: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"seen": 0, "correct": 0, "wrong": 0, "unanswered": 0, "obtained": 0.0, "total": 0.0}
    )

    for r in results:
        for cb in r.chapter_breakdown or []:
            ch_id = cb.get("chapter_id")
            if not ch_id:
                continue
            bucket = exam_ch_agg[ch_id]
            bucket["seen"] += int(cb.get("total_questions", 0) or 0)
            bucket["correct"] += int(cb.get("correct", 0) or 0)
            bucket["wrong"] += int(cb.get("wrong", 0) or 0)
            bucket["unanswered"] += int(cb.get("unanswered", 0) or 0)
            bucket["obtained"] += float(cb.get("obtained_marks", 0) or 0)
            bucket["total"] += float(cb.get("total_marks", 0) or 0)

    for ex in exams:
        res = result_by_exam_id.get(ex.id)
        remaining_live = compute_remaining_seconds(ex, now=now) if ex.exam_status == "in_progress" else 0
        if res and ex.start_time and res.submitted_at:
            elapsed = int((_ensure_utc(res.submitted_at) - _ensure_utc(ex.start_time)).total_seconds())
            time_taken = max(0, min(ex.duration_seconds, elapsed))
        elif ex.exam_status == "in_progress":
            time_taken = max(0, ex.duration_seconds - remaining_live)
        else:
            time_taken = max(0, ex.duration_seconds - int(ex.remaining_time or 0))

        real_exams.append({
            "exam_id": ex.id,
            "exam_title": ex.exam_title,
            "exam_mode": ex.exam_mode,
            "include_descriptive": ex.include_descriptive,
            "exam_status": ex.exam_status,
            "is_timed_out": ex.exam_status == "in_progress" and remaining_live == 0,
            "total_questions": ex.total_questions,
            "duration_seconds": ex.duration_seconds,
            "remaining_time": remaining_live if ex.exam_status == "in_progress" else int(ex.remaining_time or 0),
            "time_taken_seconds": time_taken,
            "start_time": _ensure_utc(ex.start_time).isoformat(),
            "submitted_at": _ensure_utc(res.submitted_at).isoformat() if res else None,
            "has_result": res is not None,
            "total_marks": res.total_marks if res else None,
            "obtained_marks": res.obtained_marks if res else None,
            "pending_manual_marks": res.pending_manual_marks if res else 0.0,
            "correct_count": res.correct_count if res else None,
            "wrong_count": res.wrong_count if res else None,
            "unanswered_count": res.unanswered_count if res else None,
            "manual_review_count": res.manual_review_count if res else 0,
            "percentage": res.percentage if res else None,
            "chapters_tested_count": len(res.chapter_breakdown or []) if res else len(ex.chapter_ids or []),
        })

    # Preloaded published chapters stay warm in SQLAlchemy identity map for build_learning_session_summary
    learning_sessions_payload = []
    for s in sessions[:50]:
        ls_sum = build_learning_session_summary(db, s)
        ls_sum.update({
            "session_status": s.session_status,
            "total_attempts": s.total_attempts,
            "first_attempt_correct_count": len(s.first_attempt_correct or []),
            "required_retry_count": len(s.required_retry_questions or []),
            "created_at": _ensure_utc(s.created_at).isoformat() if s.created_at else None,
            "updated_at": _ensure_utc(s.updated_at).isoformat() if s.updated_at else None,
        })
        learning_sessions_payload.append(ls_sum)

    published_q_ids: set[str] = catalog["published_q_ids"]
    completed_ids = {
        qid
        for s in sessions
        for qid in (s.completed_questions or [])
        if qid in published_q_ids
    }
    chapter_progress = []
    for ch in catalog["chapters"]:
        ch_q_ids = catalog["q_ids_by_chapter"].get(ch.id, [])
        ch_total = len(ch_q_ids)
        ch_done = sum(1 for qid in ch_q_ids if qid in completed_ids)
        ex_stat = exam_ch_agg.get(ch.id)
        ex_seen = int(ex_stat["seen"]) if ex_stat else 0
        ex_correct = int(ex_stat["correct"]) if ex_stat else 0
        ex_wrong = int(ex_stat["wrong"]) if ex_stat else 0
        ex_unanswered = int(ex_stat["unanswered"]) if ex_stat else 0
        chapter_progress.append({
            "chapter_id": ch.id,
            "chapter_number": ch.chapter_number,
            "tamil_title": ch.tamil_title,
            "total_questions": ch_total,
            "completed_questions": ch_done,
            "remaining_questions": max(0, ch_total - ch_done),
            "learning_percent": round((ch_done / ch_total) * 100, 1) if ch_total else 0.0,
            "exam_questions_seen": ex_seen,
            "exam_correct": ex_correct,
            "exam_wrong": ex_wrong,
            "exam_unanswered": ex_unanswered,
            "exam_accuracy_percent": round((ex_correct / ex_seen) * 100, 1) if ex_seen > 0 else None,
        })

    recent_activity = []
    for ls in learning_sessions_payload[:10]:
        recent_activity.append({
            "type": "learning",
            "id": ls["id"],
            "title": ls["chapter_title"],
            "subtitle": f"{ls['mode']} • {ls['completed_count']}/{ls['total_questions']} ({ls['progress_percent']}%)",
            "status": ls["session_status"],
            "timestamp": ls["updated_at"],
        })
    for ex_item in real_exams[:10]:
        ts = ex_item["submitted_at"] or ex_item["start_time"]
        sub = (
            f"{ex_item['obtained_marks']}/{ex_item['total_marks']} marks ({ex_item['percentage']}%)"
            if ex_item["has_result"]
            else f"{ex_item['total_questions']} questions • {ex_item['exam_status']}"
        )
        recent_activity.append({
            "type": "exam",
            "id": ex_item["exam_id"],
            "title": ex_item["exam_title"],
            "subtitle": sub,
            "status": ex_item["exam_status"],
            "timestamp": ts,
        })
    recent_activity.sort(key=lambda item: item["timestamp"] or "", reverse=True)

    return {
        "student": summary,
        "real_exams": real_exams,
        "learning_sessions": learning_sessions_payload,
        "chapter_progress": chapter_progress,
        "recent_activity": recent_activity[:15],
    }
