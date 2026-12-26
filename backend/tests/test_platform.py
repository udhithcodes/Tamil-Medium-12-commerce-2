"""
Comprehensive end-to-end automated verification suite covering:
  - Seeded PDF completeness (all 28 chapters, 403 questions)
  - 5-question retry queue & strict batch locking
  - Learning session resume persistence
  - Descriptive question reveal & self-assessment (no auto-fail)
  - Real Exam balanced backend randomization & zero duplicates
  - Real Exam insufficient-question error handling (150 MCQ vs 140 available)
  - Real Exam strict answer-key hiding while in progress
  - Real Exam immediate auto-save, offline batch autosave, and resume
  - Server-side countdown expiry auto-grading
  - Duplicate submission idempotency
  - Cross-student isolation (student A cannot access student B data)
  - Admin RBAC enforcement & verification publishing
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

TEST_DB = BACKEND_DIR / "test_suite.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["ALLOW_DEV_AUTH"] = "true"
os.environ["ENVIRONMENT"] = "test"
os.environ["RATE_LIMIT_PER_MINUTE"] = "2000"

from app.core.config import get_settings  # noqa: E402
from app.database.session import Base, SessionLocal, engine  # noqa: E402
from app.database.seed import seed_database_if_empty  # noqa: E402
from app.main import app  # noqa: E402
from app.models.entities import Exam, LearningAttempt, LearningSession, Question  # noqa: E402

get_settings.cache_clear()

STUDENT_A = {
    "X-Dev-User-Id": "11111111-1111-1111-1111-111111111111",
    "X-Dev-User-Email": "student_a@test.com",
    "X-Dev-User-Name": "Student A",
    "X-Dev-User-Role": "student",
}
STUDENT_B = {
    "X-Dev-User-Id": "33333333-3333-3333-3333-333333333333",
    "X-Dev-User-Email": "student_b@test.com",
    "X-Dev-User-Name": "Student B",
    "X-Dev-User-Role": "student",
}
ADMIN = {
    "X-Dev-User-Id": "22222222-2222-2222-2222-222222222222",
    "X-Dev-User-Email": "admin@test.com",
    "X-Dev-User-Name": "Admin User",
    "X-Dev-User-Role": "admin",
}


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    if TEST_DB.exists():
        TEST_DB.unlink()
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_database_if_empty(db)
    yield
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()


client = TestClient(app)


def _wrong_option(correct: str) -> str:
    return "ஆ" if correct != "ஆ" else "அ"


def test_health_and_auth_required():
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/chapters").status_code == 401


def test_all_28_chapters_and_403_questions_seeded():
    res = client.get("/api/chapters", headers=STUDENT_A)
    assert res.status_code == 200
    chapters = res.json()["chapters"]
    assert len(chapters) == 28
    total_q = sum(c["total_questions"] for c in chapters)
    assert total_q == 403
    # Tamil Unicode check
    assert chapters[0]["tamil_title"] == "மேலாண்மை தத்துவங்கள்"
    assert chapters[-1]["tamil_title"] == "நிறுமச் செயலர்"


def test_five_question_retry_system_and_batch_locking():
    ch1 = client.get("/api/chapters", headers=STUDENT_A).json()["chapters"][0]
    start = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_id": ch1["id"],
            "question_types": ["mcq", "very_short"],
            "restart": True,
        },
    )
    assert start.status_code == 200
    sess = start.json()
    assert sess["current_batch"] == 1
    assert len(sess["batch_question_ids"]) == 5
    q1, q2, q3, q4, q5 = sess["batch_question_ids"]

    # Trying to jump to Batch 2 question directly must be rejected!
    with SessionLocal() as db:
        q_map = {q.id: q for q in db.query(Question).all()}
        db_sess = db.get(LearningSession, sess["id"])
        batch2_q_id = next(qid for qid in db_sess.question_order if qid not in sess["batch_question_ids"])
        desc_in_sess_id = next(qid for qid in db_sess.question_order if q_map[qid].question_type == "very_short")

    bad_jump = client.post(
        "/api/learning/answer",
        headers=STUDENT_A,
        json={"session_id": sess["id"], "question_id": batch2_q_id, "selected_answer": "test"},
    )
    assert bad_jump.status_code == 400

    def answer_payload(qid: str, correct: bool) -> dict:
        q_obj = q_map[qid]
        if q_obj.question_type == "mcq":
            return {
                "session_id": sess["id"],
                "question_id": qid,
                "selected_answer": q_obj.correct_answer if correct else _wrong_option(q_obj.correct_answer),
            }
        return {
            "session_id": sess["id"],
            "question_id": qid,
            "selected_answer": "ok" if correct else "missed",
            "self_assessed_correct": correct,
        }

    # Q1 Correct, Q2 Wrong, Q3 Correct, Q4 Wrong, Q5 Correct
    r1 = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q1, True)).json()
    assert r1["is_correct"] is True

    r2 = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q2, False)).json()
    assert r2["is_correct"] is False
    assert r2["added_to_retry_queue"] is True

    r3 = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q3, True)).json()
    assert r3["is_correct"] is True

    r4 = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q4, False)).json()
    assert r4["is_correct"] is False

    r5 = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q5, True)).json()
    # Batch 1 must NOT unlock Batch 2 because Q2 & Q4 failed!
    assert r5["batch_unlocked_next"] is False
    assert r5["session"]["current_batch"] == 1
    assert r5["session"]["in_retry_phase"] is True
    assert set(r5["session"]["retry_queue"]) == {q2, q4}

    # Verify resume restores exact retry queue & next question (browser close simulation)
    resumed = client.get(f"/api/learning/resume?session_id={sess['id']}", headers=STUDENT_A).json()
    assert resumed["current_batch"] == 1
    assert resumed["in_retry_phase"] is True
    assert resumed["current_question_id"] == q2

    # Retry Q2 Correct, Q4 Wrong again -> ONLY Q4 remains in retry queue!
    rr2 = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q2, True)).json()
    assert rr2["is_correct"] is True
    assert rr2["session"]["retry_queue"] == [q4]
    assert rr2["session"]["current_batch"] == 1

    rr4_fail = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q4, False)).json()
    assert rr4_fail["is_correct"] is False
    assert rr4_fail["session"]["retry_queue"] == [q4]
    assert rr4_fail["session"]["current_batch"] == 1

    # Finally answer Q4 Correct -> Batch 1 COMPLETED & Batch 2 UNLOCKED!
    rr4_pass = client.post("/api/learning/answer", headers=STUDENT_A, json=answer_payload(q4, True)).json()
    assert rr4_pass["is_correct"] is True
    assert rr4_pass["batch_completed"] == 1
    assert rr4_pass["batch_unlocked_next"] is True
    assert rr4_pass["session"]["current_batch"] == 2
    assert rr4_pass["session"]["retry_queue"] == []
    assert rr4_pass["session"]["first_attempt_correct_count"] == 3
    assert rr4_pass["session"]["required_retry_count"] == 2

    # Verify descriptive reveal works in Learning Mode
    rev = client.get(f"/api/learning/reveal/{sess['id']}/{desc_in_sess_id}", headers=STUDENT_A)
    assert rev.status_code == 200
    assert rev.json()["answer_text"]


def test_real_exam_availability_and_insufficient_error():
    av = client.get("/api/exams/availability", headers=STUDENT_A).json()
    assert av["mcq_only_count"] == 140
    assert av["total_mixed_count"] == 403
    assert av["can_start_100_mcq"] is True
    assert av["can_start_150_mcq"] is False
    assert av["can_start_150_mixed"] is True

    # Requesting 150 MCQ-only must fail with clear 400 instead of inventing fake questions
    bad = client.post("/api/exams/start", headers=STUDENT_A, json={
        "exam_mode": "150_q", "include_descriptive": False,
    })
    assert bad.status_code == 400

    # Dedicated All 1-Mark MCQs mode selects all 140 verified MCQs in randomized order
    e1 = client.post("/api/exams/start", headers=STUDENT_A, json={
        "exam_mode": "all_mcq", "include_descriptive": True, "duration_minutes": 120,
    })
    assert e1.status_code == 200
    ex1 = e1.json()
    assert ex1["total_questions"] == 140
    q_ids_1 = [q["question_id"] for q in ex1["questions"]]
    assert len(set(q_ids_1)) == 140
    assert all(q["question_type"] == "mcq" and "correct_answer" not in q for q in ex1["questions"])

    e2 = client.post("/api/exams/start", headers=STUDENT_A, json={
        "exam_mode": "all_mcq", "duration_minutes": 120,
    }).json()
    q_ids_2 = [q["question_id"] for q in e2["questions"]]
    assert set(q_ids_1) == set(q_ids_2)
    assert q_ids_1 != q_ids_2


def test_real_exam_secrecy_autosave_resume_submit_and_idempotency():
    start = client.post("/api/exams/start", headers=STUDENT_A, json={
        "exam_mode": "100_q", "include_descriptive": False, "duration_minutes": 60,
    })
    assert start.status_code == 200
    exam = start.json()
    assert exam["total_questions"] == 100

    # Zero duplicate questions
    q_ids = [q["question_id"] for q in exam["questions"]]
    assert len(q_ids) == len(set(q_ids))

    # Strict answer key hiding during active exam
    for q in exam["questions"]:
        assert "correct_answer" not in q
        assert "answer_text" not in q
        assert "explanation" not in q

    # Cannot peek at results before submitting
    early = client.get(f"/api/exams/{exam['id']}/result", headers=STUDENT_A)
    assert early.status_code == 400

    # Answer Q1 correctly and Q2 wrongly using DB key for verification
    with SessionLocal() as db:
        key0 = db.get(Question, q_ids[0]).correct_answer
        key1 = db.get(Question, q_ids[1]).correct_answer

    s0 = client.post(f"/api/exams/{exam['id']}/answer", headers=STUDENT_A, json={
        "question_id": q_ids[0], "selected_answer": key0, "current_question_index": 1,
    }).json()
    assert s0["saved"] is True

    s1 = client.post(f"/api/exams/{exam['id']}/autosave", headers=STUDENT_A, json={
        "current_question_index": 2,
        "items": [
            {"question_id": q_ids[1], "selected_answer": _wrong_option(key1), "is_marked_for_review": True},
        ],
    }).json()
    assert s1["saved"] is True

    # Resume check
    active = client.get("/api/exams/active", headers=STUDENT_A).json()
    assert active["has_active_exam"] is True
    assert active["active_exams"][0]["exam_id"] == exam["id"]

    # Cross-student isolation: Student B CANNOT view/modify/submit Student A's exam!
    assert client.get(f"/api/exams/{exam['id']}", headers=STUDENT_B).status_code == 404
    assert client.post(f"/api/exams/{exam['id']}/submit", headers=STUDENT_B).status_code == 404

    # Submit exam and verify exact scoring
    result1 = client.post(f"/api/exams/{exam['id']}/submit", headers=STUDENT_A).json()
    assert result1["correct_count"] == 1
    assert result1["wrong_count"] == 1
    assert result1["unanswered_count"] == 98
    assert result1["obtained_marks"] == 1.0
    assert result1["total_marks"] == 100.0

    # Duplicate submission must be idempotent
    result2 = client.post(f"/api/exams/{exam['id']}/submit", headers=STUDENT_A).json()
    assert result2["obtained_marks"] == result1["obtained_marks"]
    assert result2["submitted_at"] == result1["submitted_at"]


def test_real_exam_server_side_expiry_and_mixed_descriptive():
    exam = client.post("/api/exams/start", headers=STUDENT_A, json={
        "exam_mode": "150_q", "include_descriptive": True, "duration_minutes": 10,
    }).json()
    assert exam["total_questions"] == 150

    # Save a descriptive answer if present
    desc_q = next(q for q in exam["questions"] if q["question_type"] != "mcq")
    client.post(f"/api/exams/{exam['id']}/answer", headers=STUDENT_A, json={
        "question_id": desc_q["question_id"],
        "selected_answer": "மேலாண்மை என்பது மற்றவர்களின் முயற்சியுடன் நோக்கங்களை எய்தும் கலை.",
    })

    # Fast-forward server end_time to simulate browser closed past deadline
    with SessionLocal() as db:
        e = db.get(Exam, exam["id"])
        e.end_time = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.commit()

    # Fetching exam now auto-expires it
    fetched = client.get(f"/api/exams/{exam['id']}", headers=STUDENT_A).json()
    assert fetched["exam_status"] == "expired"
    assert fetched["remaining_time"] == 0

    # Descriptive answer must be manual_review, NOT auto-wrong!
    res = client.get(f"/api/exams/{exam['id']}/result", headers=STUDENT_A).json()
    assert res["manual_review_count"] == 1
    assert res["pending_manual_marks"] == float(desc_q["marks"])


def test_learning_exam_verified_counts_and_randomization():
    expected_counts = {
        ("mcq",): 140,
        ("very_short",): 111,
        ("short",): 84,
        ("long",): 68,
        ("mcq", "very_short", "short", "long"): 403,
    }
    for q_types, expected_total in expected_counts.items():
        s1 = client.post(
            "/api/learning/start",
            headers=STUDENT_A,
            json={"question_types": list(q_types), "shuffle_mode": "mix_questions", "restart": True},
        )
        assert s1.status_code == 200
        d1 = s1.json()
        assert d1["total_questions"] == expected_total
        assert d1["shuffle_mode"] == "mix_questions"

        # Starting again (even with restart=False when 0 attempts!) must give a fresh random shuffle
        s2 = client.post(
            "/api/learning/start",
            headers=STUDENT_A,
            json={"question_types": list(q_types), "shuffle_mode": "mix_questions", "restart": False},
        )
        assert s2.status_code == 200
        d2 = s2.json()
        assert d2["total_questions"] == expected_total

        with SessionLocal() as db:
            o1 = list(db.get(LearningSession, d1["id"]).question_order)
            o2 = list(db.get(LearningSession, d2["id"]).question_order)
            assert len(o1) == len(set(o1)) == expected_total
            assert o1 != o2

            if q_types == ("mcq",):
                # Ensure all 140 MCQs are verified and have a non-null answer key
                qs = db.query(Question).filter(Question.id.in_(o1)).all()
                assert all(q.is_verified and q.correct_answer for q in qs)


def test_admin_rbac_and_verification_workflow():
    # Student cannot access admin routes
    assert client.get("/api/admin/overview", headers=STUDENT_A).status_code == 403
    assert client.get("/api/admin/questions", headers=STUDENT_A).status_code == 403

    # Admin can view extraction report & verify workflow
    rep = client.get("/api/admin/extraction-report", headers=ADMIN)
    assert rep.status_code == 200
    assert rep.json()["total_questions"] == 403
    assert rep.json()["verified_questions"] == 403

    unverified = client.get("/api/admin/questions?is_verified=false", headers=ADMIN).json()
    assert unverified["total"] == 0

    # Admin can temporarily unverify an MCQ and re-verify it, reflected immediately in availability
    mcqs = client.get("/api/admin/questions?question_type=mcq&page_size=5", headers=ADMIN).json()
    target_q = mcqs["questions"][0]
    unver = client.put(
        f"/api/admin/questions/{target_q['id']}",
        headers=ADMIN,
        json={"is_verified": False},
    )
    assert unver.status_code == 200
    assert unver.json()["is_verified"] is False
    assert client.get("/api/exams/availability", headers=STUDENT_A).json()["mcq_only_count"] == 139

    ver = client.post(
        f"/api/admin/questions/{target_q['id']}/verify",
        headers=ADMIN,
        json={"is_verified": True, "needs_review": False, "correct_answer": target_q["correct_answer"]},
    )
    assert ver.status_code == 200
    assert ver.json()["is_verified"] is True

    # Student sees full 140 verified MCQs restored in availability
    av = client.get("/api/exams/availability", headers=STUDENT_A).json()
    assert av["mcq_only_count"] == 140


def test_overlapping_version_answers_and_final_submit_items_are_never_dropped():
    start = client.post("/api/exams/start", headers=STUDENT_A, json={
        "exam_mode": "100_q", "include_descriptive": False, "duration_minutes": 60,
    })
    assert start.status_code == 200
    exam = start.json()
    q_ids = [q["question_id"] for q in exam["questions"]]

    with SessionLocal() as db:
        keys = {
            q.id: q.correct_answer
            for q in db.query(Question).filter(Question.id.in_(q_ids)).all()
        }

    # Simulate rapid concurrent clicks all carrying stale expected_version=1
    for i in range(95):
        r = client.post(f"/api/exams/{exam['id']}/answer", headers=STUDENT_A, json={
            "question_id": q_ids[i],
            "selected_answer": keys[q_ids[i]],
            "is_visited": True,
            "current_question_index": i + 1,
            "expected_version": 1,
        })
        assert r.status_code == 200
        payload = r.json()
        assert payload["saved"] is True
        assert payload["conflict"] is False

    # Final 5 questions sent atomically alongside /submit (even without prior /autosave)
    final_items = [
        {"question_id": q_ids[i], "selected_answer": keys[q_ids[i]], "is_visited": True}
        for i in range(95, 100)
    ]
    res = client.post(f"/api/exams/{exam['id']}/submit", headers=STUDENT_A, json={
        "current_question_index": 99,
        "items": final_items,
    }).json()

    assert res["correct_count"] == 100
    assert res["wrong_count"] == 0
    assert res["unanswered_count"] == 0
    assert res["obtained_marks"] == 100.0
    assert res["percentage"] == 100.0


def test_two_and_three_mark_point_checklist_and_batch_summary():
    # Start a Learning Exam with ONLY 2-mark (very_short) and 3-mark (short) questions
    start = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "question_types": ["very_short", "short"],
            "restart": True,
        },
    )
    assert start.status_code == 200
    sess = start.json()
    assert len(sess["batch_question_ids"]) == 5

    # Verify 1-line/paragraph 2M answer keeps 1 unbroken line while 4-bullet answer keeps 4 points
    from app.services.learning_service import split_answer_into_points  # noqa: PLC0415

    with SessionLocal() as db:
        ch1_vshorts = (
            db.query(Question)
            .filter(Question.question_type == "very_short", Question.question_number.in_(["1", "2"]))
            .all()
        )
        ch1_q1 = next(q for q in ch1_vshorts if q.question_number == "1" and "மற்றவர்களின்" in (q.answer_text or ""))
        ch1_q2 = next(q for q in ch1_vshorts if q.question_number == "2" and "கணக்கியல்" in (q.answer_text or ""))
        assert len(split_answer_into_points(ch1_q1.answer_text, "very_short")) == 1
        assert len(split_answer_into_points(ch1_q2.answer_text, "very_short")) == 4

    # Check all 5 questions in randomized batch: Q1, Q3, Q5 all 'yes'; Q2 and Q4 get one 'no'
    curr = sess["current_question"]
    last_res = None
    for idx in range(5):
        q = (last_res["session"] if last_res else sess)["current_question"]
        pts = q["answer_points"]
        assert len(pts) >= 1
        checks = [
            {
                "point_index": i,
                "point_text": pt,
                "status": "no" if (idx in (1, 3) and i == 0) else "yes",
            }
            for i, pt in enumerate(pts)
        ]
        r = client.post(
            "/api/learning/answer",
            headers=STUDENT_A,
            json={
                "session_id": sess["id"],
                "question_id": q["id"],
                "selected_answer": "",
                "point_checks": checks,
            },
        )
        assert r.status_code == 200
        last_res = r.json()

    # Reveal Source Answer endpoint must still work for 2M/3M questions
    rev = client.get(f"/api/learning/reveal/{sess['id']}/{curr['id']}", headers=STUDENT_A)
    assert rev.status_code == 200
    assert rev.json()["answer_text"]

    # After 5th question, batch_summary reports exact counts: 3 Yes questions, 2 No questions
    summary = last_res["batch_summary"]
    assert summary is not None
    assert summary["batch_number"] == 1
    assert summary["total_questions"] == 5
    assert summary["correct_questions_count"] == 3
    assert summary["incorrect_questions_count"] == 2
    assert summary["has_retry_questions"] is True
    assert summary["retry_count"] == 2
    assert summary["total_no_points"] == 2
    assert summary["total_yes_points"] >= 5

    # Re-test both missed questions cleanly with all 'yes' -> Batch 1 unlocks Batch 2!
    for _ in range(2):
        q = last_res["session"]["current_question"]
        pts = q["answer_points"]
        checks = [{"point_index": i, "point_text": pt, "status": "yes"} for i, pt in enumerate(pts)]
        last_res = client.post(
            "/api/learning/answer",
            headers=STUDENT_A,
            json={
                "session_id": sess["id"],
                "question_id": q["id"],
                "selected_answer": "",
                "point_checks": checks,
            },
        ).json()

    final_summary = last_res["batch_summary"]
    assert final_summary["correct_questions_count"] == 5
    assert final_summary["incorrect_questions_count"] == 0
    assert final_summary["has_retry_questions"] is False
    assert last_res["batch_unlocked_next"] is True
    assert last_res["session"]["current_batch"] == 2


def test_mcq_five_question_batch_retry_with_repeated_mistakes():
    # 1-Mark MCQs use the 5-Question Batch Retry System:
    # Wrong questions repeat until answered correctly (even across multiple wrong attempts)
    # before Batch 2 can unlock.
    start = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={"question_types": ["mcq"], "shuffle_mode": "original", "restart": True},
    )
    assert start.status_code == 200
    sess = start.json()
    assert sess["learning_flow"] == "batch_5"
    assert sess["total_questions"] == 140
    assert sess["total_batches"] == 28
    assert sess["current_batch"] == 1
    assert len(sess["batch_question_ids"]) == 5

    q1, q2, q3, q4, q5 = sess["batch_question_ids"]
    with SessionLocal() as db:
        q_keys = {q.id: q.correct_answer for q in db.query(Question).filter(Question.question_type == "mcq").all()}
        order = list(db.get(LearningSession, sess["id"]).question_order)
        batch2_q_id = order[5]

    # Batch 1 pass: Q1 right, Q2 wrong, Q3 right, Q4 wrong, Q5 right
    curr = sess
    for qid, is_right in [(q1, True), (q2, False), (q3, True), (q4, False), (q5, True)]:
        assert curr["current_question_id"] == qid
        ans = q_keys[qid] if is_right else _wrong_option(q_keys[qid])
        res = client.post(
            "/api/learning/answer",
            headers=STUDENT_A,
            json={"session_id": sess["id"], "question_id": qid, "selected_answer": ans},
        )
        assert res.status_code == 200
        fb = res.json()
        assert fb["is_correct"] is is_right
        curr = fb["session"]

    # Batch 2 MUST stay locked and retry queue holds Q2 and Q4
    assert curr["current_batch"] == 1
    assert curr["in_retry_phase"] is True
    assert curr["retry_queue"] == [q2, q4]
    assert fb["batch_unlocked_next"] is False
    assert fb["batch_summary"]["has_retry_questions"] is True
    assert fb["batch_summary"]["retry_count"] == 2

    # Cannot jump to Batch 2 while retry questions remain
    jump_res = client.post(
        "/api/learning/answer",
        headers=STUDENT_A,
        json={"session_id": sess["id"], "question_id": batch2_q_id, "selected_answer": q_keys[batch2_q_id]},
    )
    assert jump_res.status_code == 400

    # Retry Q2 -> answered right -> only Q4 remains
    r_q2 = client.post(
        "/api/learning/answer",
        headers=STUDENT_A,
        json={"session_id": sess["id"], "question_id": q2, "selected_answer": q_keys[q2]},
    )
    assert r_q2.status_code == 200
    fb_q2 = r_q2.json()
    assert fb_q2["is_correct"] is True
    assert fb_q2["batch_unlocked_next"] is False
    assert fb_q2["session"]["retry_queue"] == [q4]
    assert fb_q2["session"]["current_question_id"] == q4

    # Retry Q4 -> answered WRONG AGAIN -> Q4 must stay in retry queue and ask Q4 again!
    r_q4_wrong = client.post(
        "/api/learning/answer",
        headers=STUDENT_A,
        json={"session_id": sess["id"], "question_id": q4, "selected_answer": _wrong_option(q_keys[q4])},
    )
    assert r_q4_wrong.status_code == 200
    fb_q4_wrong = r_q4_wrong.json()
    assert fb_q4_wrong["is_correct"] is False
    assert fb_q4_wrong["batch_unlocked_next"] is False
    assert fb_q4_wrong["session"]["current_batch"] == 1
    assert fb_q4_wrong["session"]["in_retry_phase"] is True
    assert fb_q4_wrong["session"]["retry_queue"] == [q4]
    assert fb_q4_wrong["session"]["current_question_id"] == q4

    # Retry Q4 again -> answered RIGHT -> Batch 1 complete, Batch 2 unlocks!
    r_q4_right = client.post(
        "/api/learning/answer",
        headers=STUDENT_A,
        json={"session_id": sess["id"], "question_id": q4, "selected_answer": q_keys[q4]},
    )
    assert r_q4_right.status_code == 200
    fb_q4_right = r_q4_right.json()
    assert fb_q4_right["is_correct"] is True
    assert fb_q4_right["batch_completed"] == 1
    assert fb_q4_right["batch_unlocked_next"] is True
    assert fb_q4_right["session"]["current_batch"] == 2
    assert fb_q4_right["session"]["in_retry_phase"] is False
    assert fb_q4_right["session"]["retry_queue"] == []
    assert fb_q4_right["session"]["completed_count"] == 5


def test_learning_shuffle_modes_and_multi_chapter_selection():
    chapters = client.get("/api/chapters", headers=STUDENT_A).json()["chapters"]
    selected_ids = [chapters[0]["id"], chapters[1]["id"], chapters[2]["id"]]
    expected_mcq_count = sum(chapters[i]["breakdown"]["mcq"] for i in range(3))
    assert expected_mcq_count == 15

    # 1. Original Order (default): deterministic question order + original option order
    o1 = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={"chapter_ids": selected_ids, "question_types": ["mcq"], "restart": True},
    )
    assert o1.status_code == 200
    d_orig1 = o1.json()
    assert d_orig1["shuffle_mode"] == "original"
    assert d_orig1["total_questions"] == expected_mcq_count
    assert d_orig1["chapter_ids"] == selected_ids

    o2 = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_ids": selected_ids,
            "question_types": ["mcq"],
            "shuffle_mode": "original",
            "restart": True,
        },
    )
    assert o2.status_code == 200
    d_orig2 = o2.json()

    with SessionLocal() as db:
        order_orig1 = list(db.get(LearningSession, d_orig1["id"]).question_order)
        order_orig2 = list(db.get(LearningSession, d_orig2["id"]).question_order)
        assert order_orig1 == order_orig2
        q_map = {q.id: q for q in db.query(Question).filter(Question.id.in_(order_orig1)).all()}

    first_db_q = q_map[order_orig1[0]]
    assert [opt["text"] for opt in d_orig1["current_question"]["options"]] == [
        opt["text"] for opt in first_db_q.options
    ]
    assert [opt["key"] for opt in d_orig1["current_question"]["options"]] == [
        opt["key"] for opt in first_db_q.options
    ]

    # 2. Mix Questions: question order shuffled, answer options stay in original DB order
    mq = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_ids": selected_ids,
            "question_types": ["mcq"],
            "shuffle_mode": "mix_questions",
            "restart": True,
        },
    )
    assert mq.status_code == 200
    d_mq = mq.json()
    assert d_mq["shuffle_mode"] == "mix_questions"
    with SessionLocal() as db:
        order_mq = list(db.get(LearningSession, d_mq["id"]).question_order)
    assert set(order_mq) == set(order_orig1)
    assert order_mq != order_orig1
    mq_db_q = q_map[d_mq["current_question"]["id"]]
    assert [opt["text"] for opt in d_mq["current_question"]["options"]] == [
        opt["text"] for opt in mq_db_q.options
    ]

    # 3. Mix Answer Options: textbook question order kept, options shuffled & mapped cleanly
    mo = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_ids": selected_ids,
            "question_types": ["mcq"],
            "shuffle_mode": "mix_options",
            "restart": True,
        },
    )
    assert mo.status_code == 200
    d_mo = mo.json()
    assert d_mo["shuffle_mode"] == "mix_options"
    with SessionLocal() as db:
        order_mo = list(db.get(LearningSession, d_mo["id"]).question_order)
    assert order_mo == order_orig1

    # Resume preserves deterministic per-session shuffled option order and grades accurately
    curr_sess = d_mo
    saw_permuted_options = False
    for idx in range(5):
        cq = curr_sess["current_question"]
        db_q = q_map[cq["id"]]
        orig_texts = [opt["text"] for opt in db_q.options]
        shown_texts = [opt["text"] for opt in cq["options"]]
        if shown_texts != orig_texts:
            saw_permuted_options = True
        # Original key-to-text mapping must be intact and display_key sequential
        orig_by_key = {opt["key"]: opt["text"] for opt in db_q.options}
        for pos, opt in enumerate(cq["options"]):
            assert orig_by_key[opt["key"]] == opt["text"]
            assert opt["display_key"] == ["அ", "ஆ", "இ", "ஈ"][pos]

        # Re-checking resume keeps exact same shuffled option order for current question
        resumed = client.get(f"/api/learning/resume?session_id={curr_sess['id']}", headers=STUDENT_A)
        assert resumed.status_code == 200
        assert resumed.json()["current_question"]["options"] == cq["options"]

        ans = client.post(
            "/api/learning/answer",
            headers=STUDENT_A,
            json={
                "session_id": curr_sess["id"],
                "question_id": cq["id"],
                "selected_answer": db_q.correct_answer,
            },
        )
        assert ans.status_code == 200
        fb = ans.json()
        assert fb["is_correct"] is True
        curr_sess = fb["session"]
    assert saw_permuted_options is True

    # 4. Mix Both: shuffles both question order and options, without altering DB records
    mb = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_ids": selected_ids,
            "question_types": ["mcq"],
            "shuffle_mode": "mix_both",
            "restart": True,
        },
    )
    assert mb.status_code == 200
    d_mb = mb.json()
    assert d_mb["shuffle_mode"] == "mix_both"
    with SessionLocal() as db:
        order_mb = list(db.get(LearningSession, d_mb["id"]).question_order)
        fresh_q_map = {q.id: q for q in db.query(Question).filter(Question.id.in_(order_orig1)).all()}
    assert set(order_mb) == set(order_orig1)
    assert order_mb != order_orig1
    # Verify DB option records were never overwritten
    for qid in order_orig1:
        assert fresh_q_map[qid].options == q_map[qid].options
        assert fresh_q_map[qid].correct_answer == q_map[qid].correct_answer


def test_interactive_2m_w3schools_section_and_retry_flow():
    from app.services.learning_service import _build_interactive_2m_spec, serialize_learning_question

    start = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={"mode": "interactive_2m", "shuffle_mode": "original", "restart": True},
    )
    assert start.status_code == 200
    sess = start.json()
    assert sess["mode"] == "interactive_2m"
    assert sess["shuffle_mode"] == "original"
    assert sess["learning_flow"] == "batch_5"
    assert sess["total_questions"] == 111
    assert len(sess["batch_question_ids"]) == 5

    # Inspect specs across all 111 very_short questions
    from app.models.entities import Chapter

    with SessionLocal() as db:
        ch_map = {c.id: c for c in db.query(Chapter).all()}
        all_2m = db.query(Question).filter(Question.question_type == "very_short", Question.is_published.is_(True)).all()
        assert len(all_2m) == 111
        specs = {}
        template_counts = {"list": 0, "sentence": 0, "fallback": 0}
        for q in all_2m:
            ch_obj = ch_map.get(q.chapter_id)
            spec = _build_interactive_2m_spec(db, q)
            specs[q.id] = spec
            if spec is None:
                template_counts["fallback"] += 1
            else:
                template_counts[spec["template_kind"]] += 1
                assert len(spec["expected_answers"]) >= 1
                assert len(spec["raw_options"]) > len(spec["expected_answers"])
                assert len(set(spec["raw_options"])) == len(spec["raw_options"])
                # Serializer must never leak expected_answers to the student
                pub = serialize_learning_question(
                    q,
                    ch_obj,
                    session_id=sess["id"],
                    shuffle_mode="original",
                    learning_mode="interactive_2m",
                    interactive_spec=spec,
                )
                assert pub["interactive_2m"] is not None
                assert pub["interactive_2m"]["blank_count"] == len(spec["expected_answers"])
                assert len(pub["interactive_2m"]["options"]) == len(spec["raw_options"])
                assert "expected_answers" not in pub["interactive_2m"]
                assert pub["reading_answer_text"] == q.answer_text
                assert pub["easy_answer_text"] and len(pub["easy_answer_text"].strip()) >= 10
                assert "0ரை" not in pub["easy_answer_text"]
                assert "/மே" not in pub["easy_answer_text"]
                std_pub = serialize_learning_question(q, ch_obj, learning_mode="standard")
                assert std_pub["reading_answer_text"] is None
                assert std_pub["easy_answer_text"] is None
                hints = pub["interactive_2m"].get("hints")
                assert hints and hints["summary"] and len(hints["clues"]) == len(spec["expected_answers"])

        assert template_counts["list"] >= 15
        assert template_counts["sentence"] >= 70
        assert template_counts["fallback"] == 0

    # Walk through Batch 1 of 2-mark questions: answer Q1, Q3, Q5 correctly and Q2, Q4 wrongly
    q_ids = sess["batch_question_ids"]
    curr = sess
    assert sess["current_question"]["easy_answer_text"]
    for idx, qid in enumerate(q_ids):
        cq = curr["current_question"]
        assert cq["id"] == qid
        spec = specs[qid]
        should_pass = idx in (0, 2, 4)

        if spec is None:
            payload = {
                "session_id": curr["id"],
                "question_id": qid,
                "self_assessed_correct": should_pass,
            }
        else:
            blank_count = len(spec["expected_answers"])
            if should_pass:
                placed = list(spec["expected_answers"])
                if spec["evaluation_mode"] == "unordered":
                    # Order shouldn't matter for unordered bullet-list blanks
                    placed = list(reversed(placed))
            else:
                wrong_pool = [txt for txt in spec["raw_options"] if txt not in spec["expected_answers"]]
                placed = (wrong_pool * 2)[:blank_count]
            payload = {
                "session_id": curr["id"],
                "question_id": qid,
                "interactive_answers": placed,
            }

        res = client.post("/api/learning/answer", headers=STUDENT_A, json=payload)
        assert res.status_code == 200
        fb = res.json()
        assert fb["is_correct"] is should_pass
        assert bool(fb["answer_text"])
        if spec is not None:
            ifb = fb["interactive_feedback"]
            assert ifb is not None
            assert ifb["is_correct"] is should_pass
            if not should_pass:
                assert fb["explanation"]
                if ifb["evaluation_mode"] == "ordered":
                    assert any(not item["is_correct"] for item in ifb["items"])
                else:
                    assert len(ifb["wrong_picks"]) > 0 or len(ifb["missing_expected"]) > 0
        assert fb["added_to_retry_queue"] is (not should_pass)
        curr = fb["session"]

    # After finishing initial 5 in Batch 1 with 2 wrong, Batch 2 must stay locked and retry_queue must hold [Q2, Q4]
    assert curr["current_batch"] == 1
    assert curr["in_retry_phase"] is True
    assert curr["retry_queue"] == [q_ids[1], q_ids[3]]

    # Resuming restores interactive_2m mode and exact retry question Q2
    resumed = client.get(f"/api/learning/resume?session_id={curr['id']}", headers=STUDENT_A)
    assert resumed.status_code == 200
    curr = resumed.json()
    assert curr["mode"] == "interactive_2m"
    assert curr["current_question_id"] == q_ids[1]

    # Retry Q2 and Q4 correctly to unlock Batch 2
    for expected_qid in (q_ids[1], q_ids[3]):
        cq = curr["current_question"]
        assert cq["id"] == expected_qid
        spec = specs[expected_qid]
        payload = (
            {
                "session_id": curr["id"],
                "question_id": expected_qid,
                "self_assessed_correct": True,
            }
            if spec is None
            else {
                "session_id": curr["id"],
                "question_id": expected_qid,
                "interactive_answers": list(spec["expected_answers"]),
            }
        )
        ans = client.post("/api/learning/answer", headers=STUDENT_A, json=payload)
        assert ans.status_code == 200
        fb = ans.json()
        assert fb["is_correct"] is True
        curr = fb["session"]

    assert fb["batch_unlocked_next"] is True
    assert fb["batch_completed"] == 1
    assert curr["current_batch"] == 2
    assert curr["in_retry_phase"] is False
    assert curr["retry_queue"] == []
    assert curr["completed_count"] == 5
    assert curr["pending_batch_match"] is None
    assert curr["current_question_id"] is not None
    assert curr["current_question_id"] not in q_ids

    # Refresh / resume preserves unlocked Batch 2 cleanly with no pending match
    resumed_b2 = client.get(f"/api/learning/resume?session_id={curr['id']}", headers=STUDENT_A).json()
    assert resumed_b2["current_batch"] == 2
    assert resumed_b2["pending_batch_match"] is None


def test_delete_and_clear_all_unfinished_learning_sessions():
    # Clear any prior unfinished sessions for STUDENT_B and snapshot baseline stats
    client.delete("/api/learning/sessions", headers=STUDENT_B)
    baseline = client.get("/api/profile/progress", headers=STUDENT_B).json()

    chapters = client.get("/api/chapters", headers=STUDENT_B).json()["chapters"]
    ch1_id = chapters[0]["id"]

    # 1. Start session 1 (Ch 1 MCQs) and submit 1 correct answer so attempt stats increase
    s1 = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={"chapter_ids": [ch1_id], "question_types": ["mcq"], "restart": True},
    ).json()
    q1 = s1["current_question"]
    with SessionLocal() as db:
        q1_key = db.get(Question, q1["id"]).correct_answer

    ans1 = client.post(
        "/api/learning/answer",
        headers=STUDENT_B,
        json={"session_id": s1["id"], "question_id": q1["id"], "selected_answer": q1_key},
    )
    assert ans1.status_code == 200

    # 2. Start session 2 (Interactive 2-Mark with mix_both)
    s2 = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={"mode": "interactive_2m", "shuffle_mode": "mix_both", "restart": True},
    ).json()

    mid_progress = client.get("/api/profile/progress", headers=STUDENT_B).json()
    assert mid_progress["has_active_learning"] is True
    assert mid_progress["unfinished_learning_count"] == 2
    assert mid_progress["active_learning_id"] == s2["id"]
    assert mid_progress["active_learning_summary"]["mode"] == "interactive_2m"
    assert mid_progress["active_learning_summary"]["shuffle_mode"] == "mix_both"
    assert mid_progress["total_answered_attempts"] == baseline["total_answered_attempts"] + 1
    assert mid_progress["correct_answers"] == baseline["correct_answers"] + 1

    # 3. Cross-student isolation: STUDENT_A cannot delete STUDENT_B's session
    forbidden = client.delete(f"/api/learning/sessions/{s1['id']}", headers=STUDENT_A)
    assert forbidden.status_code == 404

    # 4. Delete session 1 -> removes both session row & its LearningAttempt row and reverts stats
    del_s1 = client.delete(f"/api/learning/sessions/{s1['id']}", headers=STUDENT_B)
    assert del_s1.status_code == 200
    assert del_s1.json() == {"deleted": True, "session_id": s1["id"]}

    with SessionLocal() as db:
        assert db.get(LearningSession, s1["id"]) is None
        attempts_left = db.query(LearningAttempt).filter(LearningAttempt.session_id == s1["id"]).count()
        assert attempts_left == 0

    after_del_progress = client.get("/api/profile/progress", headers=STUDENT_B).json()
    assert after_del_progress["unfinished_learning_count"] == 1
    assert after_del_progress["active_learning_id"] == s2["id"]
    assert after_del_progress["total_answered_attempts"] == baseline["total_answered_attempts"]
    assert after_del_progress["correct_answers"] == baseline["correct_answers"]

    # 5. Completed session protection: finish Chapter 1 MCQs and verify completed sessions cannot be deleted
    s3 = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={"chapter_ids": [ch1_id], "question_types": ["mcq"], "restart": True},
    ).json()
    curr = s3
    while curr["session_status"] != "completed":
        cq = curr["current_question"]
        with SessionLocal() as db:
            ans_key = db.get(Question, cq["id"]).correct_answer
        fb = client.post(
            "/api/learning/answer",
            headers=STUDENT_B,
            json={"session_id": curr["id"], "question_id": cq["id"], "selected_answer": ans_key},
        ).json()
        curr = fb["session"]
    assert curr["session_status"] == "completed"

    cannot_del_completed = client.delete(f"/api/learning/sessions/{s3['id']}", headers=STUDENT_B)
    assert cannot_del_completed.status_code == 400

    # 6. Create one more unfinished session, then Clear All -> removes only unfinished sessions
    s4 = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={"chapter_ids": [ch1_id], "question_types": ["short"], "restart": True},
    ).json()

    clear_res = client.delete("/api/learning/sessions", headers=STUDENT_B)
    assert clear_res.status_code == 200
    clear_data = clear_res.json()
    assert clear_data["deleted_count"] == 2
    assert set(clear_data["deleted_session_ids"]) == {s2["id"], s4["id"]}

    resume_after = client.get("/api/learning/resume", headers=STUDENT_B).json()
    assert resume_after["has_unfinished"] is False
    assert resume_after["sessions"] == []

    final_progress = client.get("/api/profile/progress", headers=STUDENT_B).json()
    assert final_progress["has_active_learning"] is False
    assert final_progress["active_learning_id"] is None
    assert final_progress["active_learning_summary"] is None
    assert final_progress["unfinished_learning_count"] == 0

    with SessionLocal() as db:
        assert db.get(LearningSession, s3["id"]) is not None
        assert db.get(LearningSession, s2["id"]) is None
        assert db.get(LearningSession, s4["id"]) is None


def test_interactive_3m_and_combined_2m_3m_category_flow():
    from app.services.learning_service import _build_interactive_2m_spec, serialize_learning_question

    # 1. Start Interactive 3-Marks (short answers) -> all 84 3-mark questions
    start_3m = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "mode": "interactive_2m",
            "question_types": ["short"],
            "shuffle_mode": "original",
            "restart": True,
        },
    )
    assert start_3m.status_code == 200
    sess = start_3m.json()
    assert sess["mode"] == "interactive_2m"
    assert sess["question_types"] == ["short"]
    assert sess["total_questions"] == 84

    # Validate specs across all 84 3-mark questions (no raw table pipes / tree drawing leakage)
    from app.models.entities import Chapter

    with SessionLocal() as db:
        ch_map = {c.id: c for c in db.query(Chapter).all()}
        all_3m = (
            db.query(Question)
            .filter(Question.question_type == "short", Question.is_published.is_(True))
            .all()
        )
        assert len(all_3m) == 84
        specs = {}
        kinds = {"list": 0, "sentence": 0, "fallback": 0}
        for q in all_3m:
            ch_obj = ch_map.get(q.chapter_id)
            spec = _build_interactive_2m_spec(db, q)
            specs[q.id] = spec
            if spec is None:
                kinds["fallback"] += 1
            else:
                kinds[spec["template_kind"]] += 1
                assert len(spec["expected_answers"]) >= 1
                assert len(spec["raw_options"]) > len(spec["expected_answers"])
                for seg in spec["segments"]:
                    if seg.get("content"):
                        assert "|" not in seg["content"]
                        assert "├──" not in seg["content"]
                pub = serialize_learning_question(
                    q,
                    ch_obj,
                    session_id=sess["id"],
                    shuffle_mode="original",
                    learning_mode="interactive_2m",
                    interactive_spec=spec,
                )
                assert pub["interactive_2m"] is not None
                assert "expected_answers" not in pub["interactive_2m"]
                assert pub["reading_answer_text"] == q.answer_text
                assert pub["easy_answer_text"] and len(pub["easy_answer_text"].strip()) >= 10

        assert kinds["list"] >= 10
        assert kinds["sentence"] >= 30
        assert kinds["fallback"] == 0

    # Walk Batch 1 of Interactive 3-Marks: miss Q2, answer others right, then pass Q2 retry to unlock Batch 2
    q_ids = sess["batch_question_ids"]
    curr = sess
    assert sess["current_question"]["easy_answer_text"]
    for idx, qid in enumerate(q_ids):
        cq = curr["current_question"]
        assert cq["id"] == qid
        assert cq["question_type"] == "short"
        spec = specs[qid]
        should_pass = idx != 1
        if spec is None:
            payload = {"session_id": curr["id"], "question_id": qid, "self_assessed_correct": should_pass}
        else:
            if should_pass:
                placed = list(spec["expected_answers"])
            else:
                wrong_pool = [t for t in spec["raw_options"] if t not in spec["expected_answers"]]
                placed = (wrong_pool * 3)[: len(spec["expected_answers"])]
            payload = {"session_id": curr["id"], "question_id": qid, "interactive_answers": placed}
        fb = client.post("/api/learning/answer", headers=STUDENT_A, json=payload).json()
        assert fb["is_correct"] is should_pass
        if not should_pass and spec is not None:
            assert fb["interactive_feedback"] is not None
            assert fb["interactive_feedback"]["is_correct"] is False
            assert fb["explanation"]
            assert fb["answer_text"]
        curr = fb["session"]

    assert curr["current_batch"] == 1
    assert curr["retry_queue"] == [q_ids[1]]

    # Retry Q2 correctly -> unlocks Batch 2
    spec2 = specs[q_ids[1]]
    retry_payload = (
        {"session_id": curr["id"], "question_id": q_ids[1], "self_assessed_correct": True}
        if spec2 is None
        else {
            "session_id": curr["id"],
            "question_id": q_ids[1],
            "interactive_answers": list(spec2["expected_answers"]),
        }
    )
    retry_fb = client.post("/api/learning/answer", headers=STUDENT_A, json=retry_payload).json()
    assert retry_fb["is_correct"] is True
    assert retry_fb["batch_unlocked_next"] is True
    assert retry_fb["session"]["current_batch"] == 2
    assert retry_fb["session"]["pending_batch_match"] is None
    assert retry_fb["session"]["current_question_id"] is not None

    # 2. Combined Interactive 2-Marks + 3-Marks -> all 195 questions (111 + 84)
    combined = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "mode": "interactive_2m",
            "question_types": ["very_short", "short"],
            "restart": True,
        },
    )
    assert combined.status_code == 200
    cd = combined.json()
    assert cd["total_questions"] == 195

    # 3. Single-chapter first-attempt pass + partial final batch (<5) unlocks directly without Match
    chapters = client.get("/api/chapters", headers=STUDENT_B).json()["chapters"]
    ch1 = next(c for c in chapters if c["breakdown"]["very_short"] > 0)
    sc = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={"chapter_ids": [ch1["id"]], "question_types": ["very_short"], "mode": "interactive_2m", "restart": True},
    ).json()
    total_ch_q = sc["total_questions"]
    with SessionLocal() as db:
        ch_qs = {
            q.id: q
            for q in db.query(Question)
            .filter(Question.chapter_id == ch1["id"], Question.question_type == "very_short")
            .all()
        }
        ch_specs = {qid: _build_interactive_2m_spec(db, q) for qid, q in ch_qs.items()}

    sc_curr = sc
    while sc_curr["session_status"] != "completed":
        assert sc_curr.get("pending_batch_match") is None
        qid = sc_curr["current_question_id"]
        assert qid is not None
        fb_loop = client.post(
            "/api/learning/answer",
            headers=STUDENT_B,
            json={
                "session_id": sc_curr["id"],
                "question_id": qid,
                "interactive_answers": list(ch_specs[qid]["expected_answers"]),
            },
        ).json()
        assert fb_loop["is_correct"] is True
        sc_curr = fb_loop["session"]

    assert sc_curr["session_status"] == "completed"
    assert sc_curr["completed_count"] == total_ch_q
    assert set(cd["question_types"]) == {"very_short", "short"}


def test_interactive_2m_setup_payload_and_postgres_constraint_sync():
    from sqlalchemy.exc import IntegrityError
    from app.database import schema_sync
    from app.services.learning_service import start_learning_session

    # 1. Exact payload sent by LearningSetupPage when clicking Interactive 2-Marks (111 questions)
    res = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={
            "chapter_id": None,
            "chapter_ids": [],
            "question_types": ["very_short"],
            "mode": "interactive_2m",
            "shuffle_mode": "original",
            "restart": False,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["mode"] == "interactive_2m"
    assert data["question_types"] == ["very_short"]
    assert data["total_questions"] == 111
    assert data["current_question"] is not None

    # 2. Verify schema_sync upgrades stale PostgreSQL mode/exam_mode CHECK constraints and caches
    executed_sql: list[str] = []

    class _FakeTx:
        def execute(self, stmt):
            executed_sql.append(str(stmt))

    class _FakeConnCtx:
        def __init__(self, is_tx: bool):
            self.is_tx = is_tx

        def __enter__(self):
            if self.is_tx:
                return _FakeTx()
            return self

        def __exit__(self, *_args):
            return False

        def execute(self, _stmt):
            class _Rows:
                def all(self_inner):
                    return [
                        (
                            "learning_sessions",
                            "learning_sessions_mode_check",
                            "CHECK ((mode = ANY (ARRAY['standard'::text, 'incorrect_only'::text])))",
                        ),
                        (
                            "exams",
                            "exams_exam_mode_check",
                            "CHECK ((exam_mode = ANY (ARRAY['100_q'::text, '150_q'::text, 'full_syllabus'::text, 'chapter_wise'::text, 'custom'::text])))",
                        ),
                    ]

            return _Rows()

    class _FakeUrl:
        def render_as_string(self, hide_password: bool = True) -> str:
            return "postgresql+psycopg://postgres:***@localhost:5432/postgres"

    class _FakeDialect:
        name = "postgresql"

    class _FakePgEngine:
        dialect = _FakeDialect()
        url = _FakeUrl()

        def connect(self):
            return _FakeConnCtx(is_tx=False)

        def begin(self):
            return _FakeConnCtx(is_tx=True)

    # Note: schema_sync only resolves isinstance(bind, Engine) or getattr(bind, "engine", None)
    class _FakePgConnWrapper:
        engine = _FakePgEngine()

    schema_sync._SYNCED_BINDS.clear()
    try:
        ok = schema_sync.ensure_postgres_mode_constraints(_FakePgConnWrapper())
        assert ok is True
        joined = "\n".join(executed_sql)
        assert "SET LOCAL lock_timeout" in joined
        assert "learning_sessions_mode_check" in joined
        assert "match_following" in joined
        assert "exams_exam_mode_check" in joined

        # Cached on second call -> no extra DDL
        executed_sql.clear()
        assert schema_sync.ensure_postgres_mode_constraints(_FakePgConnWrapper()) is True
        assert executed_sql == []
    finally:
        schema_sync._SYNCED_BINDS.clear()

    # 3. Verify check-constraint IntegrityError triggers force sync retry inside start_learning_session
    called_force: list[bool] = []
    orig_sync = schema_sync.ensure_postgres_mode_constraints
    orig_learning_sync = __import__("app.services.learning_service", fromlist=["ensure_postgres_mode_constraints"])

    def _patched_sync(bind, *, force: bool = False):
        if force:
            called_force.append(True)
        return orig_sync(bind, force=force)

    with SessionLocal() as db:
        orig_commit = db.commit
        commit_calls = {"n": 0}

        def _flaky_commit():
            commit_calls["n"] += 1
            if commit_calls["n"] == 1:
                raise IntegrityError(
                    "INSERT",
                    {},
                    Exception('new row violates check constraint "learning_sessions_mode_check"'),
                )
            return orig_commit()

        orig_attr = orig_learning_sync.ensure_postgres_mode_constraints
        orig_learning_sync.ensure_postgres_mode_constraints = _patched_sync
        db.commit = _flaky_commit
        try:
            recovered = start_learning_session(
                db=db,
                user_id=STUDENT_B["X-Dev-User-Id"],
                chapter_id=None,
                chapter_ids=[],
                question_types=["very_short"],
                mode="interactive_2m",
                shuffle_mode="original",
                restart=True,
            )
            assert recovered["mode"] == "interactive_2m"
            assert commit_calls["n"] == 2
            assert called_force == [True]
        finally:
            orig_learning_sync.ensure_postgres_mode_constraints = orig_attr


def test_admin_student_analytics_and_detail_endpoints():
    STUDENT_C = {
        "X-Dev-User-Id": "44444444-4444-4444-4444-444444444444",
        "X-Dev-User-Email": "student_c@test.com",
        "X-Dev-User-Name": "Student C",
        "X-Dev-User-Role": "student",
    }
    assert client.get("/api/profile", headers=STUDENT_C).status_code == 200

    # Student C starts one in-progress exam (unsubmitted) and Student A has already submitted exams in prior tests
    unsubmitted_start = client.post(
        "/api/exams/start",
        headers=STUDENT_C,
        json={"exam_mode": "100_q", "include_descriptive": False, "duration_minutes": 30},
    )
    assert unsubmitted_start.status_code == 200
    unsubmitted_exam_id = unsubmitted_start.json()["id"]

    # RBAC: non-admin cannot inspect student progress endpoints
    assert client.get("/api/admin/students", headers=STUDENT_A).status_code == 403
    assert (
        client.get(f"/api/admin/students/{STUDENT_A['X-Dev-User-Id']}", headers=STUDENT_A).status_code
        == 403
    )

    # Admin overview includes engagement KPIs alongside existing content health keys
    ov_res = client.get("/api/admin/overview", headers=ADMIN)
    assert ov_res.status_code == 200
    ov = ov_res.json()
    assert ov["total_chapters"] == 28
    assert ov["total_questions"] == 403
    assert ov["student_exams_started"] >= ov["student_exams_completed"] >= 1
    assert ov["in_progress_exams"] >= 1
    assert ov["average_exam_score"] is not None
    assert ov["total_learning_attempts"] >= 1
    assert ov["learning_accuracy_percentage"] is not None
    assert ov["active_students_7d"] >= 1

    # Admin students list includes category breakdown + exam attendance + results
    st_res = client.get("/api/admin/students", headers=ADMIN)
    assert st_res.status_code == 200
    students_map = {row["id"]: row for row in st_res.json()["students"]}

    sa = students_map[STUDENT_A["X-Dev-User-Id"]]
    assert sa["exams_completed"] >= 1
    assert sa["exams_taken"] == sa["exams_completed"]
    assert sa["exams_started"] >= sa["exams_completed"]
    assert sa["best_exam_percentage"] is not None
    assert sa["average_exam_percentage"] is not None
    assert sa["latest_exam_percentage"] is not None
    assert sa["last_active_at"] is not None
    assert sa["category_progress"]["mcq"]["total"] == 140
    assert sa["category_progress"]["very_short"]["total"] == 111
    assert sa["category_progress"]["short"]["total"] == 84
    assert sa["category_progress"]["long"]["total"] == 68
    assert sa["total_chapters"] == 28

    sc = students_map[STUDENT_C["X-Dev-User-Id"]]
    assert sc["exams_started"] == 1
    assert sc["exams_completed"] == 0
    assert sc["exams_in_progress"] == 1
    assert sc["latest_exam_percentage"] is None

    # Student detail endpoint returns complete exam log, learning sessions, and 28-chapter breakdown
    det_res = client.get(f"/api/admin/students/{STUDENT_A['X-Dev-User-Id']}", headers=ADMIN)
    assert det_res.status_code == 200
    det = det_res.json()
    assert det["student"]["id"] == STUDENT_A["X-Dev-User-Id"]
    assert len(det["real_exams"]) >= sa["exams_started"]
    assert len(det["learning_sessions"]) >= 1
    assert len(det["chapter_progress"]) == 28
    assert any(ch["exam_questions_seen"] > 0 for ch in det["chapter_progress"])
    assert len(det["recent_activity"]) >= 1

    # Admin can open any student's completed exam result paper directly
    completed_exam = next(ex for ex in det["real_exams"] if ex["has_result"])
    admin_paper = client.get(f"/api/exams/{completed_exam['exam_id']}/result", headers=ADMIN)
    assert admin_paper.status_code == 200

    # Student C detail shows in-progress exam without fake score
    det_c = client.get(f"/api/admin/students/{STUDENT_C['X-Dev-User-Id']}", headers=ADMIN)
    assert det_c.status_code == 200
    c_exams = det_c.json()["real_exams"]
    assert len(c_exams) == 1
    assert c_exams[0]["exam_id"] == unsubmitted_exam_id
    assert c_exams[0]["exam_status"] == "in_progress"
    assert c_exams[0]["has_result"] is False

    # Unknown or non-student ID returns 404
    assert client.get("/api/admin/students/00000000-0000-0000-0000-000000000000", headers=ADMIN).status_code == 404


def test_match_following_2m_and_3m_standalone_mode():
    # Clear unfinished sessions for clean verification
    client.delete("/api/learning/sessions", headers=STUDENT_A)

    # 1. Start Match the Following (2-Marks) -> all 111 2-mark questions, directly in Batch 1 Match
    s2 = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_id": None,
            "chapter_ids": [],
            "question_types": ["very_short"],
            "mode": "match_following",
            "shuffle_mode": "original",
            "restart": True,
        },
    )
    assert s2.status_code == 200
    curr = s2.json()
    assert curr["mode"] == "match_following"
    assert curr["question_types"] == ["very_short"]
    assert curr["total_questions"] == 111
    assert curr["total_batches"] == 23
    assert curr["current_batch"] == 1
    assert curr["current_question_id"] is None
    assert curr["current_question"] is None

    pm = curr["pending_batch_match"]
    assert pm is not None
    assert pm["batch_number"] == 1
    assert pm["round_number"] == 1
    assert pm["total_pairs"] == 5
    q_ids = [q["question_id"] for q in pm["questions"]]
    assert len(q_ids) == 5
    for sa in pm["shuffled_answers"]:
        assert "source_question_id" not in sa
    for mq in pm["questions"]:
        assert mq.get("hint") is not None
        assert mq["hint"]["summary"]
        assert len(mq["hint"]["clues"]) >= 1
        joined_clues = " ".join(mq["hint"]["clues"])
        assert "___" in joined_clues
        assert not any(c in joined_clues for c in ("|", "├", "└", "│"))

    # Verify all 195 published 2M + 3M questions generate clean masked Match hints
    from app.models.entities import Chapter
    from app.services.learning_service import _build_match_following_hint

    with SessionLocal() as db:
        ch_map = {c.id: c for c in db.query(Chapter).all()}
        all_match_qs = (
            db.query(Question)
            .filter(
                Question.question_type.in_(["very_short", "short"]),
                Question.is_published.is_(True),
                Question.is_verified.is_(True),
            )
            .all()
        )
        assert len(all_match_qs) == 195
        for q_item in all_match_qs:
            hint_obj = _build_match_following_hint(q_item, ch_map.get(q_item.chapter_id))
            assert hint_obj["summary"]
            assert len(hint_obj["clues"]) >= 1
            joined_hint = " ".join(hint_obj["clues"])
            assert "___" in joined_hint
            assert not any(c in joined_hint for c in ("|", "├", "└", "│"))

    with SessionLocal() as db:
        ans_by_qid = {
            q.id: (q.answer_text or "").strip()
            for q in db.query(Question).filter(Question.id.in_(q_ids)).all()
        }
    key_by_ans_text = {sa["answer_text"].strip(): sa["answer_key"] for sa in pm["shuffled_answers"]}

    # 2. Wrong tap on Q1 with Q2's answer -> must NOT strike out, counts as incorrect attempt + missed retry
    wrong_key = key_by_ans_text[ans_by_qid[q_ids[1]]]
    bad_tap = client.post(
        "/api/learning/match/attempt",
        headers=STUDENT_A,
        json={"session_id": curr["id"], "batch_number": 1, "question_id": q_ids[0], "answer_key": wrong_key},
    )
    assert bad_tap.status_code == 200
    bad_data = bad_tap.json()
    assert bad_data["is_correct"] is False
    assert bad_data["wrong_attempts_count"] == 1
    assert bad_data["total_match_attempts"] == 1
    assert bad_data["session"]["total_attempts"] == 1
    assert bad_data["session"]["pending_batch_match"]["wrong_qids"] == [q_ids[0]]
    assert q_ids[0] not in bad_data["session"]["pending_batch_match"]["matched_qids"]
    assert wrong_key not in bad_data["session"]["pending_batch_match"]["matched_answer_keys"]

    # 3. Match all 5 pairs correctly one by one -> each strikes out immediately
    # Because Q1 had a wrong tap earlier, completing all 5 starts missed-only Round 2 with [Q1]
    last_tap = bad_data
    for idx, qid in enumerate(q_ids):
        ans_key = key_by_ans_text[ans_by_qid[qid]]
        tap_res = client.post(
            "/api/learning/match/attempt",
            headers=STUDENT_A,
            json={"session_id": curr["id"], "batch_number": 1, "question_id": qid, "answer_key": ans_key},
        )
        assert tap_res.status_code == 200
        last_tap = tap_res.json()
        assert last_tap["is_correct"] is True
        if idx < len(q_ids) - 1:
            assert qid in last_tap["session"]["pending_batch_match"]["matched_qids"]
            reuse_err = client.post(
                "/api/learning/match/attempt",
                headers=STUDENT_A,
                json={"session_id": curr["id"], "batch_number": 1, "question_id": qid, "answer_key": ans_key},
            )
            assert reuse_err.status_code == 400

    assert last_tap["round_completed"] is True
    assert last_tap["round_has_errors"] is True
    assert last_tap["retry_round_started"] is True
    assert last_tap["retry_question_count"] == 1
    assert last_tap["batch_unlocked_next"] is False
    assert last_tap["session"]["current_batch"] == 1

    # 4. Refresh / resume preserves Round 2 and Dashboard summary reports match_following
    resumed = client.get(f"/api/learning/resume?session_id={curr['id']}", headers=STUDENT_A).json()
    assert resumed["mode"] == "match_following"
    r2_pm = resumed["pending_batch_match"]
    assert r2_pm["round_number"] == 2
    assert [q["question_id"] for q in r2_pm["questions"]] == [q_ids[0]]
    assert r2_pm["questions"][0].get("hint") is not None
    assert "___" in " ".join(r2_pm["questions"][0]["hint"]["clues"])
    assert len(r2_pm["shuffled_answers"]) >= 2

    prog = client.get("/api/profile/progress", headers=STUDENT_A).json()
    assert prog["active_learning_summary"]["mode"] == "match_following"

    # 5. Match Q1 cleanly in Round 2 -> unlocks Batch 2 directly with pending_batch_match (no Fill-in-Blanks)
    r2_keys = {sa["answer_text"].strip(): sa["answer_key"] for sa in r2_pm["shuffled_answers"]}
    r2_ok = client.post(
        "/api/learning/match/attempt",
        headers=STUDENT_A,
        json={
            "session_id": curr["id"],
            "batch_number": 1,
            "question_id": q_ids[0],
            "answer_key": r2_keys[ans_by_qid[q_ids[0]]],
        },
    ).json()
    assert r2_ok["is_correct"] is True
    assert r2_ok["round_completed"] is True
    assert r2_ok["round_has_errors"] is False
    assert r2_ok["batch_unlocked_next"] is True
    b2_sess = r2_ok["session"]
    assert b2_sess["current_batch"] == 2
    assert b2_sess["current_question_id"] is None
    assert b2_sess["completed_count"] == 5
    assert b2_sess["first_attempt_correct_count"] == 4
    assert b2_sess["required_retry_count"] == 1
    assert b2_sess["retry_queue"] == []
    assert b2_sess["pending_batch_match"] is not None
    assert b2_sess["pending_batch_match"]["batch_number"] == 2

    # 6. Start Match the Following (3-Marks) -> 84 questions & Combined 2M+3M -> 195 questions
    s3 = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={"question_types": ["short"], "mode": "match_following", "restart": True},
    )
    assert s3.status_code == 200
    assert s3.json()["total_questions"] == 84

    s_both = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={"question_types": ["very_short", "short"], "mode": "match_following", "restart": True},
    )
    assert s_both.status_code == 200
    assert s_both.json()["total_questions"] == 195

    # 7. Complete a full single-chapter Match the Following session across partial final batch -> results 100%
    chapters = client.get("/api/chapters", headers=STUDENT_B).json()["chapters"]
    ch1 = next(c for c in chapters if c["breakdown"]["short"] > 0)
    sc = client.post(
        "/api/learning/start",
        headers=STUDENT_B,
        json={"chapter_ids": [ch1["id"]], "question_types": ["short"], "mode": "match_following", "restart": True},
    ).json()
    total_ch_q = sc["total_questions"]
    with SessionLocal() as db:
        ch_qs = {
            q.id: (q.answer_text or "").strip()
            for q in db.query(Question)
            .filter(Question.chapter_id == ch1["id"], Question.question_type == "short")
            .all()
        }

    sc_curr = sc
    seen_match_batches = 0
    while sc_curr["session_status"] != "completed":
        pm_cur = sc_curr["pending_batch_match"]
        assert pm_cur is not None
        assert sc_curr["current_question_id"] is None
        km = {sa["answer_text"].strip(): sa["answer_key"] for sa in pm_cur["shuffled_answers"]}
        last_m = None
        for q in pm_cur["questions"]:
            qid = q["question_id"]
            last_m = client.post(
                "/api/learning/match/attempt",
                headers=STUDENT_B,
                json={
                    "session_id": sc_curr["id"],
                    "batch_number": pm_cur["batch_number"],
                    "question_id": qid,
                    "answer_key": km[ch_qs[qid]],
                },
            ).json()
            assert last_m["is_correct"] is True
        assert last_m["round_completed"] is True
        seen_match_batches += 1
        sc_curr = last_m["session"]

    assert seen_match_batches == (total_ch_q + 4) // 5
    assert sc_curr["completed_count"] == total_ch_q
    res_resp = client.get(f"/api/learning/sessions/{sc['id']}/result", headers=STUDENT_B)
    assert res_resp.status_code == 200
    res_data = res_resp.json()
    assert res_data["completed_questions"] == total_ch_q
    assert res_data["accuracy_percentage"] == 100.0


def test_results_practice_incorrect_and_restart_same_practice():
    chapters = client.get("/api/chapters", headers=STUDENT_A).json()["chapters"]
    ch1 = next(c for c in chapters if c["breakdown"]["very_short"] >= 2)

    # 1. Start a single-chapter 2-mark session with mix_questions, fail Q1 once, then finish session
    s = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_ids": [ch1["id"]],
            "question_types": ["very_short"],
            "mode": "standard",
            "shuffle_mode": "mix_questions",
            "restart": True,
        },
    ).json()
    total_q = s["total_questions"]
    assert total_q >= 2
    missed_qid = s["current_question"]["id"]

    curr = s
    failed_once = False
    while curr["session_status"] != "completed":
        cq = curr["current_question"]
        assert cq is not None
        pts = cq["answer_points"] or []
        mark_wrong = (cq["id"] == missed_qid and not failed_once)
        if mark_wrong:
            failed_once = True
        checks = [
            {"point_index": idx, "point_text": pt, "status": "no" if (mark_wrong and idx == 0) else "yes"}
            for idx, pt in enumerate(pts)
        ]
        fb = client.post(
            "/api/learning/answer",
            headers=STUDENT_A,
            json={
                "session_id": curr["id"],
                "question_id": cq["id"],
                "point_checks": checks,
            },
        ).json()
        curr = fb["session"]

    # 2. Results endpoint returns missed count + original config needed by Restart Same Practice
    res = client.get(f"/api/learning/sessions/{s['id']}/result", headers=STUDENT_A).json()
    assert res["questions_requiring_retries"] == 1
    assert res["chapter_ids"] == [ch1["id"]]
    assert res["question_types"] == ["very_short"]
    assert res["mode"] == "standard"
    assert res["shuffle_mode"] == "mix_questions"

    # 3. Practice Incorrect Questions Again launches ONLY that 1 missed question in same mode/type
    retry_res = client.post("/api/learning/retry", headers=STUDENT_A, json={"session_id": s["id"]})
    assert retry_res.status_code == 200
    retry_sess = retry_res.json()
    assert retry_sess["id"] != s["id"]
    assert retry_sess["session_status"] == "in_progress"
    assert retry_sess["mode"] == "standard"
    assert retry_sess["question_types"] == ["very_short"]
    assert retry_sess["total_questions"] == 1
    assert retry_sess["current_question_id"] == missed_qid

    # Completing that 1 missed question cleanly finishes with 0 retries -> retrying again returns 400
    cq_r = retry_sess["current_question"]
    finish_r = client.post(
        "/api/learning/answer",
        headers=STUDENT_A,
        json={
            "session_id": retry_sess["id"],
            "question_id": missed_qid,
            "point_checks": [{"point_index": i, "point_text": p, "status": "yes"} for i, p in enumerate(cq_r["answer_points"])],
        },
    ).json()
    assert finish_r["session"]["session_status"] == "completed"
    no_more = client.post("/api/learning/retry", headers=STUDENT_A, json={"session_id": retry_sess["id"]})
    assert no_more.status_code == 400

    # 4. Restart Same Practice launches a fresh session with exact full chapter questions & mode
    restarted = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={
            "chapter_id": res["chapter_id"],
            "chapter_ids": res["chapter_ids"],
            "question_types": res["question_types"],
            "mode": res["mode"],
            "shuffle_mode": res["shuffle_mode"],
            "restart": True,
        },
    )
    assert restarted.status_code == 200
    rs = restarted.json()
    assert rs["id"] != s["id"]
    assert rs["total_questions"] == total_q
    assert rs["mode"] == "standard"
    assert rs["shuffle_mode"] == "mix_questions"

    # 5. Match the Following single missed question retry preserves decoys (>= 2 shuffled options)
    sm = client.post(
        "/api/learning/start",
        headers=STUDENT_A,
        json={"chapter_ids": [ch1["id"]], "question_types": ["very_short"], "mode": "match_following", "restart": True},
    ).json()
    pm = sm["pending_batch_match"]
    q0 = pm["questions"][0]["question_id"]
    q1 = pm["questions"][1]["question_id"]
    with SessionLocal() as db:
        ans_map = {
            q.id: (q.answer_text or "").strip()
            for q in db.query(Question).filter(Question.chapter_id == ch1["id"], Question.question_type == "very_short").all()
        }
    key_map = {sa["answer_text"].strip(): sa["answer_key"] for sa in pm["shuffled_answers"]}
    client.post(
        "/api/learning/match/attempt",
        headers=STUDENT_A,
        json={"session_id": sm["id"], "batch_number": 1, "question_id": q0, "answer_key": key_map[ans_map[q1]]},
    )
    sc_m = sm
    while sc_m["session_status"] != "completed":
        pm_c = sc_m["pending_batch_match"]
        km_c = {sa["answer_text"].strip(): sa["answer_key"] for sa in pm_c["shuffled_answers"]}
        for q_item in pm_c["questions"]:
            resp_m = client.post(
                "/api/learning/match/attempt",
                headers=STUDENT_A,
                json={"session_id": sc_m["id"], "batch_number": pm_c["batch_number"], "question_id": q_item["question_id"], "answer_key": km_c[ans_map[q_item["question_id"]]]},
            ).json()
            sc_m = resp_m["session"]

    sm_retry = client.post("/api/learning/retry", headers=STUDENT_A, json={"session_id": sm["id"]}).json()
    assert sm_retry["mode"] == "match_following"
    assert sm_retry["total_questions"] == 1
    assert sm_retry["pending_batch_match"]["questions"][0]["question_id"] == q0
    assert len(sm_retry["pending_batch_match"]["shuffled_answers"]) >= 2


def test_descriptive_questions_bank_2m_3m_5m_only():
    # Ensure STUDENT_B has no stale active timed exam before testing
    # 1. Strictly 2M (very_short = 111), 3M (short = 84), and 5M (long = 68) — never MCQs
    r2 = client.get("/api/chapters/questions-bank?question_type=very_short", headers=STUDENT_B)
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["question_type"] == "very_short"
    assert d2["counts"] == {"very_short": 111, "short": 84, "long": 68}
    assert d2["total"] == 111
    assert all(q["question_type"] == "very_short" and q["marks"] == 2 for q in d2["questions"])
    assert all(bool(q["answer_text"]) and bool(q["easy_answer_text"]) for q in d2["questions"])

    r3 = client.get("/api/chapters/questions-bank?question_type=short", headers=STUDENT_B)
    assert r3.status_code == 200
    d3 = r3.json()
    assert d3["total"] == 84
    assert all(q["question_type"] == "short" and q["marks"] == 3 for q in d3["questions"])
    assert all(bool(q["answer_text"]) and bool(q["easy_answer_text"]) for q in d3["questions"])

    r5 = client.get("/api/chapters/questions-bank?question_type=long", headers=STUDENT_B)
    assert r5.status_code == 200
    d5 = r5.json()
    assert d5["total"] == 68
    assert all(q["question_type"] == "long" and q["marks"] == 5 for q in d5["questions"])
    assert all(bool(q["answer_text"]) and q["easy_answer_text"] is None for q in d5["questions"])

    # 2. Requesting 1M MCQs must be rejected cleanly
    bad_mcq = client.get("/api/chapters/questions-bank?question_type=mcq", headers=STUDENT_B)
    assert bad_mcq.status_code == 422

    # 3. Chapter filter + Tamil search work accurately
    chapters = client.get("/api/chapters", headers=STUDENT_B).json()["chapters"]
    ch1 = chapters[0]
    rc = client.get(
        f"/api/chapters/questions-bank?question_type=very_short&chapter_id={ch1['id']}",
        headers=STUDENT_B,
    )
    assert rc.status_code == 200
    dc = rc.json()
    assert dc["total"] == ch1["verified_breakdown"]["very_short"]
    assert dc["counts"]["very_short"] == ch1["verified_breakdown"]["very_short"]
    assert dc["counts"]["short"] == ch1["verified_breakdown"]["short"]
    assert dc["counts"]["long"] == ch1["verified_breakdown"]["long"]
    assert all(q["chapter_id"] == ch1["id"] for q in dc["questions"])

    rs = client.get(
        "/api/chapters/questions-bank?question_type=very_short&search=மேலாண்மை",
        headers=STUDENT_B,
    )
    assert rs.status_code == 200
    assert 1 <= rs.json()["total"] < 111

    # 4. Active timed Real Exam locks answers for that student while leaving ADMIN/other users unlocked
    ex = client.post(
        "/api/exams/start",
        headers=STUDENT_B,
        json={"exam_mode": "chapter_wise", "chapter_ids": [ch1["id"]], "include_descriptive": True},
    )
    assert ex.status_code == 200
    ex_id = ex.json()["id"]

    locked_res = client.get(
        f"/api/chapters/questions-bank?question_type=very_short&chapter_id={ch1['id']}",
        headers=STUDENT_B,
    ).json()
    assert locked_res["answers_locked"] is True
    assert all(q["answer_text"] is None and q["easy_answer_text"] is None for q in locked_res["questions"])

    unlocked_other = client.get(
        f"/api/chapters/questions-bank?question_type=very_short&chapter_id={ch1['id']}",
        headers=ADMIN,
    ).json()
    assert unlocked_other["answers_locked"] is False
    assert all(bool(q["answer_text"]) for q in unlocked_other["questions"])

    # Submit STUDENT_B's exam -> answers unlock immediately afterward
    sub = client.post(f"/api/exams/{ex_id}/submit", headers=STUDENT_B)
    assert sub.status_code == 200
    after_sub = client.get(
        f"/api/chapters/questions-bank?question_type=very_short&chapter_id={ch1['id']}",
        headers=STUDENT_B,
    ).json()
    assert after_sub["answers_locked"] is False
    assert all(bool(q["answer_text"]) and bool(q["easy_answer_text"]) for q in after_sub["questions"])


def test_all_learning_sections_practice_incorrect_and_restart():
    from app.services.learning_service import _build_interactive_2m_spec

    chapters = client.get("/api/chapters", headers=STUDENT_A).json()["chapters"]
    ch1 = next(c for c in chapters if c["breakdown"]["very_short"] >= 2 and c["breakdown"]["short"] >= 2)

    with SessionLocal() as db:
        ch_questions = {
            q.id: q
            for q in db.query(Question).filter(Question.chapter_id == ch1["id"]).all()
        }
        specs = {
            qid: _build_interactive_2m_spec(db, q)
            for qid, q in ch_questions.items()
            if q.question_type in ("very_short", "short")
        }

    def build_answer_payload(cq: dict, mode: str, wrong: bool) -> dict:
        qid = cq["id"]
        if mode == "interactive_2m":
            spec = specs.get(qid)
            if spec is None:
                return {"self_assessed_correct": not wrong}
            exp = spec["expected_answers"]
            if wrong:
                bad = [o["text"] for o in cq["interactive_2m"]["options"] if o["text"] not in exp]
                placed = (bad * 4)[: len(exp)]
            else:
                placed = list(exp)
            return {"interactive_answers": placed}
        if cq["question_type"] == "mcq":
            ca = ch_questions[qid].correct_answer
            ans = next(o["key"] for o in cq["options"] if o["key"] != ca) if wrong else ca
            return {"selected_answer": ans}
        if cq.get("answer_points"):
            return {
                "point_checks": [
                    {"point_index": idx, "point_text": pt, "status": "no" if (wrong and idx == 0) else "yes"}
                    for idx, pt in enumerate(cq["answer_points"])
                ]
            }
        return {"self_assessed_correct": not wrong}

    all_modes = [
        ("MCQ 1M", ["mcq"], "standard", "mix_both"),
        ("Checklist 2M", ["very_short"], "standard", "original"),
        ("Checklist 3M", ["short"], "standard", "mix_questions"),
        ("Long Answer 5M", ["long"], "standard", "mix_questions"),
        ("Interactive 2M", ["very_short"], "interactive_2m", "original"),
        ("Interactive 3M", ["short"], "interactive_2m", "mix_both"),
        ("Interactive 2M+3M", ["very_short", "short"], "interactive_2m", "mix_questions"),
        ("Match 2M", ["very_short"], "match_following", "original"),
        ("Match 3M", ["short"], "match_following", "mix_questions"),
    ]

    for label, qtypes, mode, shuf in all_modes:
        s = client.post(
            "/api/learning/start",
            headers=STUDENT_A,
            json={
                "chapter_ids": [ch1["id"]],
                "question_types": qtypes,
                "mode": mode,
                "shuffle_mode": shuf,
                "restart": True,
            },
        )
        assert s.status_code == 200, (label, s.text)
        curr = s.json()
        total_q = curr["total_questions"]
        missed_qid: str | None = None
        failed_once = False

        if mode == "match_following":
            while curr["session_status"] != "completed":
                pm = curr["pending_batch_match"]
                assert pm is not None, label
                kmap = {sa["answer_text"].strip(): sa["answer_key"] for sa in pm["shuffled_answers"]}
                if not failed_once and len(pm["questions"]) >= 2:
                    failed_once = True
                    missed_qid = pm["questions"][0]["question_id"]
                    wrong_q_other = pm["questions"][1]["question_id"]
                    wrong_key = kmap[(ch_questions[wrong_q_other].answer_text or "").strip()]
                    tap_bad = client.post(
                        "/api/learning/match/attempt",
                        headers=STUDENT_A,
                        json={
                            "session_id": curr["id"],
                            "batch_number": pm["batch_number"],
                            "question_id": missed_qid,
                            "answer_key": wrong_key,
                        },
                    )
                    assert tap_bad.status_code == 200, (label, tap_bad.text)
                    curr = tap_bad.json()["session"]
                    pm = curr["pending_batch_match"]
                for qm in pm["questions"]:
                    if qm.get("is_matched"):
                        continue
                    tap_ok = client.post(
                        "/api/learning/match/attempt",
                        headers=STUDENT_A,
                        json={
                            "session_id": curr["id"],
                            "batch_number": pm["batch_number"],
                            "question_id": qm["question_id"],
                            "answer_key": kmap[(ch_questions[qm["question_id"]].answer_text or "").strip()],
                        },
                    )
                    assert tap_ok.status_code == 200, (label, tap_ok.text)
                    curr = tap_ok.json()["session"]
        else:
            while curr["session_status"] != "completed":
                cq = curr["current_question"]
                assert cq is not None, label
                do_wrong = not failed_once
                if do_wrong:
                    failed_once = True
                    missed_qid = cq["id"]
                payload = {"session_id": curr["id"], "question_id": cq["id"]}
                payload.update(build_answer_payload(cq, mode, do_wrong))
                ans_res = client.post("/api/learning/answer", headers=STUDENT_A, json=payload)
                assert ans_res.status_code == 200, (label, ans_res.text)
                curr = ans_res.json()["session"]

        assert missed_qid is not None, label
        res_data = client.get(f"/api/learning/sessions/{s.json()['id']}/result", headers=STUDENT_A).json()
        assert res_data["questions_requiring_retries"] == 1, (label, res_data)

        # Practice Incorrect Questions Again launches ONLY missed_qid in same mode
        ret = client.post("/api/learning/retry", headers=STUDENT_A, json={"session_id": s.json()["id"]})
        assert ret.status_code == 200, (label, ret.text)
        rj = ret.json()
        assert rj["id"] != s.json()["id"], label
        assert rj["session_status"] == "in_progress", label
        assert rj["mode"] == mode, label
        assert rj["total_questions"] == 1, label

        if mode == "match_following":
            pm_r = rj["pending_batch_match"]
            assert pm_r["questions"][0]["question_id"] == missed_qid
            assert len(pm_r["shuffled_answers"]) >= 2
            km_r = {sa["answer_text"].strip(): sa["answer_key"] for sa in pm_r["shuffled_answers"]}
            done_r = client.post(
                "/api/learning/match/attempt",
                headers=STUDENT_A,
                json={
                    "session_id": rj["id"],
                    "batch_number": pm_r["batch_number"],
                    "question_id": missed_qid,
                    "answer_key": km_r[(ch_questions[missed_qid].answer_text or "").strip()],
                },
            ).json()["session"]
            assert done_r["session_status"] == "completed"
        else:
            assert rj["current_question_id"] == missed_qid, label
            cq_r = rj["current_question"]
            if mode == "interactive_2m":
                assert cq_r["reading_answer_text"]
                assert cq_r["easy_answer_text"]
                assert cq_r["interactive_2m"] is not None
            p_r = {"session_id": rj["id"], "question_id": missed_qid}
            p_r.update(build_answer_payload(cq_r, mode, False))
            done_r = client.post("/api/learning/answer", headers=STUDENT_A, json=p_r).json()["session"]
            assert done_r["session_status"] == "completed"

        # Restart Same Practice restores full topic with original selection
        restarted = client.post(
            "/api/learning/start",
            headers=STUDENT_A,
            json={
                "chapter_id": res_data["chapter_id"],
                "chapter_ids": res_data["chapter_ids"],
                "question_types": res_data["question_types"],
                "mode": res_data["mode"],
                "shuffle_mode": res_data["shuffle_mode"],
                "restart": True,
            },
        )
        assert restarted.status_code == 200, (label, restarted.text)
        assert restarted.json()["id"] != s.json()["id"]
        assert restarted.json()["total_questions"] == total_q
        assert restarted.json()["mode"] == mode

    # Legacy fallback check: mode='interactive' + empty question_types on a 3M question + empty required_retry_questions
    with SessionLocal() as db:
        short_q = db.query(Question).filter(Question.chapter_id == ch1["id"], Question.question_type == "short").first()
        legacy = LearningSession(
            user_id=STUDENT_A["X-Dev-User-Id"],
            chapter_id=ch1["id"],
            chapter_ids=[ch1["id"]],
            question_types=[],
            mode="interactive",
            question_order=[short_q.id],
            current_question_id=None,
            current_batch=1,
            retry_queue=[],
            completed_questions=[short_q.id],
            first_attempt_correct=[],
            required_retry_questions=[],
            batch_state={"flow": "batch_5", "shuffle_mode": "original"},
            total_attempts=2,
            version=2,
            session_status="completed",
        )
        db.add(legacy)
        db.flush()
        db.add(
            LearningAttempt(
                user_id=STUDENT_A["X-Dev-User-Id"],
                session_id=legacy.id,
                question_id=short_q.id,
                selected_answer="",
                is_correct=False,
                attempt_number=1,
            )
        )
        db.commit()
        legacy_id = legacy.id
        short_qid = short_q.id

    leg_retry = client.post("/api/learning/retry", headers=STUDENT_A, json={"session_id": legacy_id})
    assert leg_retry.status_code == 200
    lrj = leg_retry.json()
    assert lrj["mode"] == "interactive_2m"
    assert lrj["question_types"] == ["short"]
    assert lrj["total_questions"] == 1
    assert lrj["current_question_id"] == short_qid



