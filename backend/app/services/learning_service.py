from __future__ import annotations

from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import Chapter, LearningAttempt, LearningSession, Question, utcnow

BATCH_SIZE = 5


def _get_batch_ids(question_order: list[str], batch_number: int) -> list[str]:
    start = (batch_number - 1) * BATCH_SIZE
    return question_order[start : start + BATCH_SIZE]


def _total_batches(question_order: list[str]) -> int:
    if not question_order:
        return 0
    return (len(question_order) + BATCH_SIZE - 1) // BATCH_SIZE


def serialize_learning_question(q: Question, ch: Chapter | None) -> dict[str, Any]:
    return {
        "id": q.id,
        "chapter_id": q.chapter_id,
        "chapter_number": ch.chapter_number if ch else None,
        "chapter_title": ch.tamil_title if ch else "",
        "question_number": q.question_number,
        "question_type": q.question_type,
        "marks": q.marks,
        "question_text": q.question_text,
        "options": q.options,
        "source_page": q.source_page,
        "is_verified": q.is_verified,
        "needs_review": q.needs_review,
        "review_note": q.review_note,
    }


def serialize_session_state(db: Session, session: LearningSession) -> dict[str, Any]:
    total_q = len(session.question_order or [])
    total_b = _total_batches(session.question_order or [])
    batch_state = session.batch_state or {}
    batch_ids = _get_batch_ids(session.question_order or [], session.current_batch)

    current_q_payload = None
    if session.current_question_id:
        q = db.get(Question, session.current_question_id)
        if q:
            ch = db.get(Chapter, q.chapter_id)
            current_q_payload = serialize_learning_question(q, ch)

    chapter_title = "All Chapters"
    if session.chapter_id:
        ch = db.get(Chapter, session.chapter_id)
        if ch:
            chapter_title = f"Chapter {ch.chapter_number} – {ch.tamil_title}"
    elif session.chapter_ids and len(session.chapter_ids) > 1:
        chapter_title = f"{len(session.chapter_ids)} Chapters Selected"

    completed_in_batch = [qid for qid in batch_ids if qid in (session.completed_questions or [])]

    return {
        "id": session.id,
        "user_id": session.user_id,
        "chapter_id": session.chapter_id,
        "chapter_ids": session.chapter_ids,
        "chapter_title": chapter_title,
        "question_types": session.question_types,
        "mode": session.mode,
        "session_status": session.session_status,
        "total_questions": total_q,
        "total_batches": total_b,
        "batch_size": BATCH_SIZE,
        "current_batch": session.current_batch,
        "batch_question_ids": batch_ids,
        "batch_completed_ids": completed_in_batch,
        "in_retry_phase": bool(batch_state.get("in_retry_phase", False)),
        "retry_queue": list(session.retry_queue or []),
        "completed_questions": list(session.completed_questions or []),
        "completed_count": len(session.completed_questions or []),
        "first_attempt_correct_count": len(session.first_attempt_correct or []),
        "required_retry_count": len(session.required_retry_questions or []),
        "total_attempts": session.total_attempts,
        "progress_percent": round((len(session.completed_questions or []) / total_q) * 100, 1) if total_q else 0.0,
        "current_question_id": session.current_question_id,
        "current_question": current_q_payload,
        "version": session.version,
        "updated_at": session.updated_at.isoformat() if session.updated_at else None,
        "created_at": session.created_at.isoformat() if session.created_at else None,
    }


def start_learning_session(
    db: Session,
    user_id: str,
    chapter_id: str | None,
    chapter_ids: list[str],
    question_types: list[str],
    mode: str = "standard",
    restart: bool = False,
) -> dict[str, Any]:
    target_chapter_ids = list(dict.fromkeys([c for c in ([chapter_id] if chapter_id else []) + chapter_ids if c]))
    single_chapter_id = target_chapter_ids[0] if len(target_chapter_ids) == 1 else None

    # Reuse unfinished session unless restarting or incorrect_only
    if not restart and mode == "standard":
        existing_q = select(LearningSession).where(
            LearningSession.user_id == user_id,
            LearningSession.session_status == "in_progress",
            LearningSession.mode == "standard",
        ).order_by(LearningSession.updated_at.desc())
        for sess in db.scalars(existing_q).all():
            if (sess.chapter_ids or []) == target_chapter_ids and sorted(sess.question_types or []) == sorted(question_types):
                return serialize_session_state(db, sess)

    # Mark previous matching in-progress session as abandoned on explicit restart
    if restart:
        prev_q = select(LearningSession).where(
            LearningSession.user_id == user_id,
            LearningSession.session_status == "in_progress",
        )
        for sess in db.scalars(prev_q).all():
            if (sess.chapter_ids or []) == target_chapter_ids and sorted(sess.question_types or []) == sorted(question_types):
                sess.session_status = "abandoned"

    stmt = (
        select(
            Question.id,
            Question.chapter_id,
            Question.question_type,
            Question.question_number,
            Question.source_page,
        )
        .join(Chapter, Chapter.id == Question.chapter_id)
        .where(
            Question.is_published.is_(True),
            Chapter.is_published.is_(True),
        )
        .order_by(Chapter.display_order.asc(), Question.question_type.asc(), Question.source_page.asc(), Question.question_number.asc())
    )
    if target_chapter_ids:
        stmt = stmt.where(Question.chapter_id.in_(target_chapter_ids))
    if question_types:
        stmt = stmt.where(Question.question_type.in_(question_types))

    questions = list(db.execute(stmt).all())

    if mode == "incorrect_only":
        wrong_ids = set(
            db.scalars(
                select(LearningAttempt.question_id).where(
                    LearningAttempt.user_id == user_id,
                    LearningAttempt.is_correct.is_(False),
                )
            ).all()
        )
        questions = [q for q in questions if q.id in wrong_ids]

    if not questions:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No questions available for this selection.",
        )

    # Preserve canonical section order: mcq -> very_short -> short -> long -> other
    type_rank = {"mcq": 0, "very_short": 1, "short": 2, "long": 3, "other": 4}
    ch_order_map = {
        row.id: row.display_order
        for row in db.execute(select(Chapter.id, Chapter.display_order)).all()
    }

    def sort_key(q: Any):
        try:
            qnum = int(str(q.question_number).strip())
        except ValueError:
            qnum = 9999
        return (ch_order_map.get(q.chapter_id, 999), type_rank.get(q.question_type, 9), qnum, q.question_number)

    questions.sort(key=sort_key)
    q_order = [q.id for q in questions]
    batch_1 = _get_batch_ids(q_order, 1)

    session = LearningSession(
        user_id=user_id,
        chapter_id=single_chapter_id,
        chapter_ids=target_chapter_ids,
        question_types=question_types,
        mode=mode,
        question_order=q_order,
        current_question_id=batch_1[0],
        current_batch=1,
        retry_queue=[],
        completed_questions=[],
        first_attempt_correct=[],
        required_retry_questions=[],
        batch_state={
            "remaining_initial": batch_1[1:],
            "in_retry_phase": False,
        },
        total_attempts=0,
        version=1,
        session_status="in_progress",
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return serialize_session_state(db, session)


def submit_learning_answer(
    db: Session,
    user_id: str,
    session_id: str,
    question_id: str,
    selected_answer: str,
    self_assessed_correct: bool | None = None,
    expected_version: int | None = None,
) -> dict[str, Any]:
    session = db.get(LearningSession, session_id)
    if not session or session.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")
    if session.session_status != "in_progress":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This learning session is already completed.")
    if expected_version is not None and expected_version != session.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Session was updated elsewhere. Please refresh to resume latest progress.",
        )

    question = db.get(Question, question_id)
    if not question:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")

    q_order = list(session.question_order or [])
    batch_ids = _get_batch_ids(q_order, session.current_batch)
    if question_id not in batch_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complete the current batch of 5 questions before moving to the next batch.",
        )

    # Evaluate answer
    if question.question_type == "mcq":
        if question.correct_answer is None:
            # Source PDF did not specify answer; allow student self-review without inventing key
            is_correct = bool(self_assessed_correct) if self_assessed_correct is not None else True
        else:
            is_correct = selected_answer.strip() == question.correct_answer.strip()
    else:
        # Descriptive question: NEVER auto-mark incorrect merely for wording difference
        if self_assessed_correct is not None:
            is_correct = bool(self_assessed_correct)
        else:
            # Reveal answer mode — record attempt without advancing until student chooses self-assessment
            is_correct = bool(selected_answer.strip())

    # Count attempt number for this question in this session
    prev_attempts = db.scalars(
        select(LearningAttempt.id).where(
            LearningAttempt.session_id == session.id,
            LearningAttempt.question_id == question.id,
        )
    ).all()
    attempt_number = len(prev_attempts) + 1

    attempt = LearningAttempt(
        user_id=user_id,
        session_id=session.id,
        question_id=question.id,
        selected_answer=selected_answer,
        is_correct=is_correct,
        attempt_number=attempt_number,
    )
    db.add(attempt)

    # Mutate copies so SQLAlchemy tracks JSON updates reliably on both Postgres & SQLite
    completed = list(session.completed_questions or [])
    retry_queue = list(session.retry_queue or [])
    first_correct = list(session.first_attempt_correct or [])
    required_retry = list(session.required_retry_questions or [])
    batch_state = dict(session.batch_state or {})
    remaining_initial = [qid for qid in batch_state.get("remaining_initial", []) if qid != question.id]
    in_retry_phase = bool(batch_state.get("in_retry_phase", False))

    if is_correct:
        if question.id not in completed:
            completed.append(question.id)
        if attempt_number == 1 and question.id not in required_retry and question.id not in first_correct:
            first_correct.append(question.id)
        retry_queue = [qid for qid in retry_queue if qid != question.id]
    else:
        if question.id not in required_retry:
            required_retry.append(question.id)
        if question.id not in retry_queue:
            retry_queue.append(question.id)

    # Compute next question strictly enforcing the 5-Question Retry System
    batch_unlocked_next = False
    batch_completed_number = None
    next_question_id: str | None = None

    if remaining_initial:
        # Still working through original 5 questions of current batch
        next_question_id = remaining_initial[0]
        remaining_initial = remaining_initial[1:]
        in_retry_phase = False
    elif retry_queue:
        # All 5 asked once, but incorrect questions remain! DO NOT UNLOCK next batch!
        # Move the just-answered wrong question to the back if multiple remain so student rotates through them
        if not is_correct and len(retry_queue) > 1 and retry_queue[0] == question.id:
            retry_queue = retry_queue[1:] + [question.id]
        next_question_id = retry_queue[0]
        in_retry_phase = True
    else:
        # ALL questions in current batch have been answered correctly at least once!
        batch_completed_number = session.current_batch
        next_batch = session.current_batch + 1
        next_batch_ids = _get_batch_ids(q_order, next_batch)
        if next_batch_ids:
            session.current_batch = next_batch
            next_question_id = next_batch_ids[0]
            remaining_initial = next_batch_ids[1:]
            in_retry_phase = False
            batch_unlocked_next = True
        else:
            session.session_status = "completed"
            next_question_id = None
            remaining_initial = []
            in_retry_phase = False

    session.completed_questions = completed
    session.retry_queue = retry_queue
    session.first_attempt_correct = first_correct
    session.required_retry_questions = required_retry
    session.batch_state = {
        "remaining_initial": remaining_initial,
        "in_retry_phase": in_retry_phase,
    }
    session.current_question_id = next_question_id
    session.total_attempts = (session.total_attempts or 0) + 1
    session.version = (session.version or 1) + 1
    session.updated_at = utcnow()

    db.commit()
    db.refresh(session)

    # Feedback payload — correct answer ALWAYS shown in Learning Mode
    explanation = question.explanation
    if not is_correct and question.question_type == "mcq" and question.correct_answer:
        correct_opt = next(
            (opt["text"] for opt in (question.options or []) if opt.get("key") == question.correct_answer),
            question.answer_text or "",
        )
        if not explanation:
            explanation = (
                f"Your selected option is incorrect. According to the source study material, "
                f"the correct answer is: {question.correct_answer}). {correct_opt}"
            )

    return {
        "is_correct": is_correct,
        "attempt_number": attempt_number,
        "correct_answer": question.correct_answer,
        "answer_text": question.answer_text,
        "explanation": explanation,
        "added_to_retry_queue": not is_correct,
        "batch_completed": batch_completed_number,
        "batch_unlocked_next": batch_unlocked_next,
        "session_completed": session.session_status == "completed",
        "session": serialize_session_state(db, session),
    }


def get_learning_session_result(db: Session, user_id: str, session_id: str) -> dict[str, Any]:
    session = db.get(LearningSession, session_id)
    if not session or session.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")

    total_q = len(session.question_order or [])
    first_correct = len(session.first_attempt_correct or [])
    required_retries = len(session.required_retry_questions or [])
    total_attempts = session.total_attempts or 0
    accuracy = round((first_correct / total_q) * 100, 1) if total_q else 0.0

    # Compute chapter-wise completion across all published chapters
    chapters = db.scalars(
        select(Chapter).where(Chapter.is_published.is_(True)).order_by(Chapter.display_order)
    ).all()
    all_completed_by_user = set(
        q_id
        for s in db.scalars(select(LearningSession).where(LearningSession.user_id == user_id)).all()
        for q_id in (s.completed_questions or [])
    )
    completed_chapters = []
    remaining_chapters = []
    for ch in chapters:
        ch_q_ids = set(
            db.scalars(
                select(Question.id).where(Question.chapter_id == ch.id, Question.is_published.is_(True))
            ).all()
        )
        if ch_q_ids and ch_q_ids.issubset(all_completed_by_user):
            completed_chapters.append({"id": ch.id, "chapter_number": ch.chapter_number, "tamil_title": ch.tamil_title})
        else:
            remaining_chapters.append({"id": ch.id, "chapter_number": ch.chapter_number, "tamil_title": ch.tamil_title})

    return {
        "session_id": session.id,
        "session_status": session.session_status,
        "total_questions": total_q,
        "completed_questions": len(session.completed_questions or []),
        "first_attempt_correct": first_correct,
        "questions_requiring_retries": required_retries,
        "total_attempts": total_attempts,
        "accuracy_percentage": accuracy,
        "completed_chapters": completed_chapters,
        "remaining_chapters": remaining_chapters,
        "chapter_ids": session.chapter_ids,
    }
