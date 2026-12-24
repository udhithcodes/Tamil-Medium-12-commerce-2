from __future__ import annotations

import json
import logging
from pathlib import Path
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.entities import Chapter, ExtractionReport, Question

logger = logging.getLogger(__name__)


def seed_database_if_empty(db: Session) -> dict[str, int]:
    """
    Idempotently seeds all 28 chapters and 403 PDF questions from questions_master.json
    when the chapters table is empty (useful for local dev and fresh Postgres deployments).
    """
    existing = db.scalar(select(Chapter.id).limit(1))
    if existing is not None:
        return {"seeded_chapters": 0, "seeded_questions": 0}

    settings = get_settings()
    master_path = Path(settings.seed_master_json)
    if not master_path.exists():
        logger.warning("Seed master JSON not found at %s", master_path)
        return {"seeded_chapters": 0, "seeded_questions": 0}

    data = json.loads(master_path.read_text(encoding="utf-8"))
    ch_count = 0
    q_count = 0

    for ch_data in data["chapters"]:
        ch = Chapter(
            chapter_number=ch_data["chapter_number"],
            tamil_title=ch_data["tamil_title"],
            source_pages=ch_data.get("source_pages"),
            display_order=ch_data["chapter_number"],
            is_published=True,
        )
        db.add(ch)
        db.flush()
        ch_count += 1

        for q_data in ch_data["questions"]:
            q = Question(
                chapter_id=ch.id,
                question_number=str(q_data["question_number"]),
                question_type=q_data["question_type"],
                marks=int(q_data["marks"]),
                marks_basis="TN_12TH_COMMERCE_STANDARD_PATTERN",
                question_text=q_data["question_text"],
                options=q_data.get("options"),
                correct_answer=q_data.get("correct_answer"),
                answer_text=q_data.get("answer_text"),
                explanation=q_data.get("explanation"),
                source_page=q_data.get("source_page"),
                is_verified=bool(q_data.get("is_verified", False)),
                needs_review=bool(q_data.get("needs_review", False)),
                review_note=q_data.get("review_note"),
                is_published=True,
            )
            db.add(q)
            q_count += 1

    report_path = Path(settings.extraction_report_json)
    if report_path.exists():
        rep = json.loads(report_path.read_text(encoding="utf-8"))
        db.add(
            ExtractionReport(
                source_document=rep["source_document"],
                total_pages=rep["total_pages"],
                total_chapters=rep["total_chapters"],
                total_questions=rep["total_questions"],
                verified_questions=rep["verified_questions"],
                flagged_for_review=rep["flagged_for_review"],
                breakdown_by_type=rep["breakdown_by_type"],
                report_notes=" ".join(rep.get("notes", [])),
            )
        )

    db.commit()
    logger.info("Seeded %d chapters and %d questions from PDF master JSON.", ch_count, q_count)
    return {"seeded_chapters": ch_count, "seeded_questions": q_count}
