from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


QuestionType = Literal["mcq", "very_short", "short", "long", "other"]


class ProfileSyncRequest(BaseModel):
    full_name: str | None = None
    avatar_url: str | None = None


class LearningStartRequest(BaseModel):
    chapter_id: str | None = None
    chapter_ids: list[str] = Field(default_factory=list)
    question_types: list[QuestionType] = Field(
        default_factory=lambda: ["mcq", "very_short", "short", "long"]
    )
    mode: Literal["standard", "incorrect_only", "interactive_2m", "interactive", "match_following"] = "standard"
    shuffle_mode: Literal["original", "mix_questions", "mix_options", "mix_both"] = "original"
    restart: bool = False


class LearningPointCheck(BaseModel):
    point_index: int = Field(..., ge=0)
    point_text: str
    status: Literal["yes", "no"]


class LearningAnswerRequest(BaseModel):
    session_id: str
    question_id: str
    selected_answer: str = ""
    self_assessed_correct: bool | None = None
    point_checks: list[LearningPointCheck] | None = None
    interactive_answers: list[str] | None = None
    expected_version: int | None = None


class LearningMatchAttemptRequest(BaseModel):
    session_id: str
    batch_number: int = Field(..., ge=1)
    question_id: str
    answer_key: str
    expected_version: int | None = None


class LearningMatchPair(BaseModel):
    question_id: str
    answer_key: str


class LearningMatchRequest(BaseModel):
    session_id: str
    batch_number: int = Field(..., ge=1)
    pairs: list[LearningMatchPair]
    expected_version: int | None = None


class LearningRetryRequest(BaseModel):
    session_id: str | None = None
    chapter_id: str | None = None


class ExamStartRequest(BaseModel):
    exam_mode: Literal["100_q", "all_mcq", "150_q", "full_syllabus", "chapter_wise", "custom"] = "100_q"
    chapter_ids: list[str] = Field(default_factory=list)
    question_count: int | None = Field(default=None, ge=1, le=500)
    include_descriptive: bool = False
    duration_minutes: int | None = Field(default=None, ge=5, le=300)
    exam_title: str | None = None


class ExamAnswerRequest(BaseModel):
    question_id: str
    selected_answer: str | None = None
    is_marked_for_review: bool | None = None
    is_visited: bool = True
    current_question_index: int | None = None
    expected_version: int | None = None


class ExamAutosaveItem(BaseModel):
    question_id: str
    selected_answer: str | None = None
    is_marked_for_review: bool | None = None
    is_visited: bool | None = None


class ExamAutosaveRequest(BaseModel):
    current_question_index: int | None = None
    items: list[ExamAutosaveItem] = Field(default_factory=list)
    expected_version: int | None = None


class AdminQuestionCreate(BaseModel):
    chapter_id: str
    question_number: str = Field(..., min_length=1, max_length=32)
    question_type: QuestionType
    marks: int = Field(..., ge=1, le=20)
    question_text: str = Field(..., min_length=2)
    options: list[dict[str, Any]] | None = None
    correct_answer: str | None = None
    answer_text: str | None = None
    explanation: str | None = None
    source_page: int | None = Field(default=None, ge=1, le=200)
    is_verified: bool = False
    needs_review: bool = False
    review_note: str | None = None
    is_published: bool = True


class AdminQuestionUpdate(BaseModel):
    chapter_id: str | None = None
    question_number: str | None = Field(default=None, min_length=1, max_length=32)
    question_type: QuestionType | None = None
    marks: int | None = Field(default=None, ge=1, le=20)
    question_text: str | None = Field(default=None, min_length=2)
    options: list[dict[str, Any]] | None = None
    correct_answer: str | None = None
    answer_text: str | None = None
    explanation: str | None = None
    source_page: int | None = Field(default=None, ge=1, le=200)
    is_verified: bool | None = None
    needs_review: bool | None = None
    review_note: str | None = None
    is_published: bool | None = None


class AdminVerifyRequest(BaseModel):
    is_verified: bool = True
    is_published: bool | None = None
    needs_review: bool = False
    review_note: str | None = None
    correct_answer: str | None = None
    answer_text: str | None = None
    marks: int | None = Field(default=None, ge=1, le=20)


class AdminManualGradeItem(BaseModel):
    question_id: str
    marks_awarded: float = Field(..., ge=0)


class AdminManualGradeRequest(BaseModel):
    items: list[AdminManualGradeItem]
