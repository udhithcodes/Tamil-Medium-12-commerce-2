from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator, CHAR

from app.database.session import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class PortableUUID(TypeDecorator):
    """Stores UUID natively on PostgreSQL and as CHAR(36) on SQLite."""
    impl = CHAR(36)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=False))
        return dialect.type_descriptor(CHAR(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return str(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return str(value)


class PortableJSON(TypeDecorator):
    """Stores JSONB natively on PostgreSQL and JSON on SQLite."""
    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(JSONB())
        return dialect.type_descriptor(JSON())


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    full_name: Mapped[str] = mapped_column(Text, default="", nullable=False)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    role: Mapped[str] = mapped_column(String(20), default="student", nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Chapter(Base):
    __tablename__ = "chapters"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    chapter_number: Mapped[int] = mapped_column(Integer, unique=True, nullable=False)
    tamil_title: Mapped[str] = mapped_column(Text, nullable=False)
    source_pages: Mapped[str | None] = mapped_column(String(40), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    questions: Mapped[list["Question"]] = relationship("Question", back_populates="chapter", cascade="all, delete-orphan")


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        UniqueConstraint("chapter_id", "question_type", "question_number", name="uq_chapter_type_qnum"),
    )

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    chapter_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("chapters.id", ondelete="CASCADE"), nullable=False, index=True)
    question_number: Mapped[str] = mapped_column(String(32), nullable=False)
    question_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    marks: Mapped[int] = mapped_column(Integer, nullable=False)
    marks_basis: Mapped[str] = mapped_column(String(64), default="TN_12TH_COMMERCE_STANDARD_PATTERN", nullable=False)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[list[dict] | None] = mapped_column(PortableJSON(), nullable=True)
    correct_answer: Mapped[str | None] = mapped_column(String(16), nullable=True)
    answer_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    needs_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    chapter: Mapped[Chapter] = relationship("Chapter", back_populates="questions")


class ExtractionReport(Base):
    __tablename__ = "extraction_reports"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    source_document: Mapped[str] = mapped_column(Text, nullable=False)
    total_pages: Mapped[int] = mapped_column(Integer, nullable=False)
    total_chapters: Mapped[int] = mapped_column(Integer, nullable=False)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    verified_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    flagged_for_review: Mapped[int] = mapped_column(Integer, nullable=False)
    breakdown_by_type: Mapped[dict] = mapped_column(PortableJSON(), nullable=False)
    report_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class LearningSession(Base):
    __tablename__ = "learning_sessions"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    chapter_id: Mapped[str | None] = mapped_column(PortableUUID(), ForeignKey("chapters.id", ondelete="SET NULL"), nullable=True, index=True)
    chapter_ids: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    question_types: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    mode: Mapped[str] = mapped_column(String(24), default="standard", nullable=False)
    question_order: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    current_question_id: Mapped[str | None] = mapped_column(PortableUUID(), ForeignKey("questions.id", ondelete="SET NULL"), nullable=True)
    current_batch: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    retry_queue: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    completed_questions: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    first_attempt_correct: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    required_retry_questions: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    batch_state: Mapped[dict] = mapped_column(PortableJSON(), default=dict, nullable=False)
    total_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    session_status: Mapped[str] = mapped_column(String(24), default="in_progress", nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class LearningAttempt(Base):
    __tablename__ = "learning_attempts"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("learning_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True)
    selected_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    attempt_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    attempted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Exam(Base):
    __tablename__ = "exams"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    exam_title: Mapped[str] = mapped_column(Text, nullable=False)
    exam_mode: Mapped[str] = mapped_column(String(24), default="custom", nullable=False)
    chapter_ids: Mapped[list[str]] = mapped_column(PortableJSON(), default=list, nullable=False)
    include_descriptive: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    current_question_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    remaining_time: Mapped[int] = mapped_column(Integer, nullable=False)
    exam_status: Mapped[str] = mapped_column(String(24), default="in_progress", nullable=False, index=True)
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    exam_questions: Mapped[list["ExamQuestion"]] = relationship(
        "ExamQuestion",
        back_populates="exam",
        cascade="all, delete-orphan",
        order_by="ExamQuestion.question_order",
    )
    result: Mapped["ExamResult | None"] = relationship("ExamResult", back_populates="exam", uselist=False)


class ExamQuestion(Base):
    __tablename__ = "exam_questions"
    __table_args__ = (
        UniqueConstraint("exam_id", "question_id", name="uq_exam_question"),
        UniqueConstraint("exam_id", "question_order", name="uq_exam_order"),
    )

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    exam_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("exams.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False)
    question_order: Mapped[int] = mapped_column(Integer, nullable=False)
    selected_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_visited: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_answered: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_marked_for_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    marks_awarded: Mapped[float | None] = mapped_column(Float, nullable=True)
    evaluation_status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    exam: Mapped[Exam] = relationship("Exam", back_populates="exam_questions")
    question: Mapped[Question] = relationship("Question")


class ExamResult(Base):
    __tablename__ = "exam_results"

    id: Mapped[str] = mapped_column(PortableUUID(), primary_key=True, default=new_uuid)
    exam_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("exams.id", ondelete="CASCADE"), unique=True, nullable=False)
    user_id: Mapped[str] = mapped_column(PortableUUID(), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    total_marks: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    obtained_marks: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    pending_manual_marks: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    wrong_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    unanswered_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    manual_review_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    percentage: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    chapter_breakdown: Mapped[list[dict]] = mapped_column(PortableJSON(), default=list, nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    exam: Mapped[Exam] = relationship("Exam", back_populates="result")
