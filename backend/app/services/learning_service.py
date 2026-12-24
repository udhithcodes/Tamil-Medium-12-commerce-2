from __future__ import annotations

import json
import re
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import Chapter, LearningAttempt, LearningSession, Question, utcnow
from app.schemas.dto import LearningPointCheck

BATCH_SIZE = 5


def _get_batch_ids(question_order: list[str], batch_number: int) -> list[str]:
    start = (batch_number - 1) * BATCH_SIZE
    return question_order[start : start + BATCH_SIZE]


def _total_batches(question_order: list[str]) -> int:
    if not question_order:
        return 0
    return (len(question_order) + BATCH_SIZE - 1) // BATCH_SIZE


def _split_text_by_words(text: str, target_parts: int) -> list[str]:
    words = text.split()
    if target_parts <= 1 or len(words) < target_parts:
        return [text]
    if target_parts == 2 and len(words) < 4:
        return [text]
    if target_parts >= 3 and len(words) < 6:
        target_parts = 2 if len(words) >= 4 else 1
    if target_parts == 1:
        return [text]

    n = len(words)
    base, rem = divmod(n, target_parts)
    parts: list[str] = []
    idx = 0
    for i in range(target_parts):
        size = base + (1 if i < rem else 0)
        chunk = " ".join(words[idx : idx + size]).strip()
        if chunk:
            parts.append(chunk)
        idx += size
    return parts


def split_answer_into_points(answer_text: str | None, question_type: str) -> list[str]:
    """
    Breaks 2-mark (`very_short`) and 3-mark (`short`) textbook answers into
    3 to 4 clean checkable points based on answer size, preserving original Tamil text.
    """
    if not answer_text or not answer_text.strip():
        return []
    raw = answer_text.strip()
    lines = [l.strip() for l in raw.splitlines() if l.strip()]

    # Markdown comparison table -> 1 point per comparison row (capped at 4)
    if any(l.startswith("|") and l.endswith("|") for l in lines):
        rows: list[list[str]] = []
        headers: list[str] = []
        for l in lines:
            if not (l.startswith("|") and l.endswith("|")):
                continue
            if re.match(r"^\|[\s\-:|]+\|$", l):
                continue
            cells = [c.strip() for c in l[1:-1].split("|")]
            if not headers:
                headers = cells
            else:
                rows.append(cells)
        pts: list[str] = []
        for r in rows:
            if len(r) >= 3 and len(headers) >= 3:
                pts.append(f"{r[0]}: {headers[1]} – {r[1]} | {headers[2]} – {r[2]}")
            else:
                pts.append(" | ".join(r))
        if len(pts) <= 4:
            return pts
        base, rem = divmod(len(pts), 4)
        out: list[str] = []
        idx = 0
        for i in range(4):
            sz = base + (1 if i < rem else 0)
            out.append("\n".join(pts[idx : idx + sz]))
            idx += sz
        return out

    cleaned_lines: list[str] = []
    current_heading = ""
    for l in lines:
        if l.startswith("[அமைப்புப் படம்"):
            continue
        is_branch = "├──" in l or "└──" in l
        l_clean = re.sub(r"^[│├└─\s]+", "", l).strip()
        l_clean = re.sub(r"^[•*▪►]+\s*", "", l_clean).strip()
        if not l_clean:
            continue
        if l_clean.startswith("- ") and cleaned_lines and len(l_clean) < 30:
            cleaned_lines[-1] = f"{cleaned_lines[-1]} ({l_clean})"
            continue
        if l_clean.endswith(":"):
            current_heading = l_clean[:-1].strip()
            continue
        if is_branch:
            current_heading = l_clean
            continue
        if current_heading and not l_clean.startswith(current_heading):
            cleaned_lines.append(f"{current_heading}: {l_clean}")
        else:
            cleaned_lines.append(l_clean)

    # Drop standalone tree root label if followed by sub-branches
    if len(cleaned_lines) > 4 and ":" not in cleaned_lines[0] and ":" in cleaned_lines[1]:
        cleaned_lines = cleaned_lines[1:]

    if not cleaned_lines:
        return [raw]

    total_chars = sum(len(x) for x in cleaned_lines)
    total_words = sum(len(x.split()) for x in cleaned_lines)
    desired = 4 if (question_type == "short" and total_chars >= 110) or total_chars >= 160 else 3

    if len(cleaned_lines) in (3, 4):
        return cleaned_lines

    if len(cleaned_lines) > 4:
        k = 4
        n = len(cleaned_lines)
        base, rem = divmod(n, k)
        chunks: list[str] = []
        idx = 0
        for i in range(k):
            sz = base + (1 if i < rem else 0)
            grp = cleaned_lines[idx : idx + sz]
            if len(grp) > 1 and ":" in grp[0]:
                pref = grp[0].split(":", 1)[0] + ": "
                if all(g.startswith(pref) for g in grp):
                    grp = [grp[0]] + [g[len(pref) :] for g in grp[1:]]
            chunks.append("\n".join(grp))
            idx += sz
        return chunks

    if len(cleaned_lines) == 2:
        p1, p2 = cleaned_lines
        if total_words < 6:
            return cleaned_lines
        if desired == 4 and len(p1.split()) >= 5 and len(p2.split()) >= 5:
            return _split_text_by_words(p1, 2) + _split_text_by_words(p2, 2)
        if len(p1) >= len(p2) and len(p1.split()) >= 4:
            return _split_text_by_words(p1, 2) + [p2]
        if len(p2.split()) >= 4:
            return [p1] + _split_text_by_words(p2, 2)
        return cleaned_lines

    single = cleaned_lines[0]
    comma_parts = [c.strip() for c in re.split(r"\s*[,;]\s+", single) if c.strip()]
    if 3 <= len(comma_parts) <= 4 and total_words >= 6:
        return comma_parts
    return _split_text_by_words(single, desired)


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
        "answer_points": (
            split_answer_into_points(q.answer_text, q.question_type)
            if q.question_type in ("very_short", "short")
            else None
        ),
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


def _parse_point_check_payload(selected_answer: str | None, is_correct: bool | None) -> dict[str, Any]:
    if selected_answer and selected_answer.startswith("{"):
        try:
            parsed = json.loads(selected_answer)
            if isinstance(parsed, dict) and parsed.get("mode") == "point_check":
                return {
                    "is_point_check": True,
                    "yes_count": int(parsed.get("yes_count", 0)),
                    "no_count": int(parsed.get("no_count", 0)),
                    "total_points": int(parsed.get("total_points", 0)),
                    "points": parsed.get("points") or [],
                }
        except (ValueError, TypeError):
            pass
    return {
        "is_point_check": False,
        "yes_count": 1 if is_correct else 0,
        "no_count": 0 if is_correct else 1,
        "total_points": 1,
        "points": None,
    }


def _build_batch_summary(
    db: Session,
    session: LearningSession,
    batch_number: int,
    retry_queue: list[str],
    batch_unlocked_next: bool,
) -> dict[str, Any]:
    batch_ids = _get_batch_ids(list(session.question_order or []), batch_number)
    questions_map = {
        q.id: q
        for q in db.scalars(select(Question).where(Question.id.in_(batch_ids))).all()
    } if batch_ids else {}

    attempts = db.scalars(
        select(LearningAttempt)
        .where(
            LearningAttempt.session_id == session.id,
            LearningAttempt.question_id.in_(batch_ids),
        )
        .order_by(LearningAttempt.attempt_number.desc())
    ).all() if batch_ids else []

    latest_by_q: dict[str, LearningAttempt] = {}
    for att in attempts:
        if att.question_id not in latest_by_q:
            latest_by_q[att.question_id] = att

    items: list[dict[str, Any]] = []
    correct_q = 0
    incorrect_q = 0
    total_yes_pts = 0
    total_no_pts = 0

    for idx, qid in enumerate(batch_ids):
        q = questions_map.get(qid)
        att = latest_by_q.get(qid)
        is_ok = bool(att.is_correct) if att else False
        if is_ok:
            correct_q += 1
        else:
            incorrect_q += 1

        pt_info = _parse_point_check_payload(att.selected_answer if att else None, is_ok)
        total_yes_pts += pt_info["yes_count"]
        total_no_pts += pt_info["no_count"]

        items.append({
            "question_id": qid,
            "order_in_batch": idx + 1,
            "question_number": q.question_number if q else str(idx + 1),
            "question_type": q.question_type if q else "very_short",
            "marks": q.marks if q else 2,
            "question_text": q.question_text if q else "",
            "is_correct": is_ok,
            "attempt_number": att.attempt_number if att else 1,
            "is_point_check": pt_info["is_point_check"],
            "yes_count": pt_info["yes_count"],
            "no_count": pt_info["no_count"],
            "total_points": pt_info["total_points"],
            "points": pt_info["points"],
        })

    return {
        "batch_number": batch_number,
        "total_questions": len(items),
        "correct_questions_count": correct_q,
        "incorrect_questions_count": incorrect_q,
        "total_yes_points": total_yes_pts,
        "total_no_points": total_no_pts,
        "has_retry_questions": len(retry_queue) > 0,
        "retry_count": len(retry_queue),
        "batch_unlocked_next": batch_unlocked_next,
        "session_completed": session.session_status == "completed",
        "items": items,
    }


def submit_learning_answer(
    db: Session,
    user_id: str,
    session_id: str,
    question_id: str,
    selected_answer: str = "",
    self_assessed_correct: bool | None = None,
    point_checks: list[LearningPointCheck] | None = None,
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
    batch_number_before = session.current_batch
    batch_ids = _get_batch_ids(q_order, batch_number_before)
    if question_id not in batch_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complete the current batch of 5 questions before moving to the next batch.",
        )

    stored_selected_answer = selected_answer
    # Evaluate answer
    if point_checks is not None and len(point_checks) > 0:
        yes_count = sum(1 for p in point_checks if p.status == "yes")
        no_count = sum(1 for p in point_checks if p.status == "no")
        is_correct = (no_count == 0 and yes_count > 0)
        stored_selected_answer = json.dumps(
            {
                "mode": "point_check",
                "yes_count": yes_count,
                "no_count": no_count,
                "total_points": len(point_checks),
                "points": [p.model_dump() for p in point_checks],
            },
            ensure_ascii=False,
        )
    elif question.question_type == "mcq":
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
        selected_answer=stored_selected_answer,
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
    was_in_retry_phase = bool(batch_state.get("in_retry_phase", False))
    retry_pass_remaining = [qid for qid in batch_state.get("retry_pass_remaining", []) if qid != question.id]
    in_retry_phase = was_in_retry_phase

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
    should_emit_batch_summary = False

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
        if not was_in_retry_phase:
            # Just completed all 5 original questions of the batch -> emit batch summary & start retry round
            should_emit_batch_summary = True
            retry_pass_remaining = list(retry_queue)
        elif not retry_pass_remaining:
            # Completed a full retry pass and questions still remain -> emit updated summary & reset pass
            should_emit_batch_summary = True
            retry_pass_remaining = list(retry_queue)
    else:
        # ALL questions in current batch have been answered correctly at least once!
        batch_completed_number = batch_number_before
        should_emit_batch_summary = True
        retry_pass_remaining = []
        next_batch = batch_number_before + 1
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
        "retry_pass_remaining": retry_pass_remaining,
    }
    session.current_question_id = next_question_id
    session.total_attempts = (session.total_attempts or 0) + 1
    session.version = (session.version or 1) + 1
    session.updated_at = utcnow()

    db.commit()
    db.refresh(session)

    batch_summary = (
        _build_batch_summary(db, session, batch_number_before, retry_queue, batch_unlocked_next)
        if should_emit_batch_summary
        else None
    )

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
        "batch_summary": batch_summary,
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
