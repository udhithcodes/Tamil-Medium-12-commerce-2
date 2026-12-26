from __future__ import annotations

import json
import random
import re
from collections import Counter
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.data.easy_notes_2m_3m import get_easy_note_for_question
from app.database.schema_sync import ensure_postgres_mode_constraints
from app.models.entities import Chapter, LearningAttempt, LearningSession, Question, utcnow
from app.schemas.dto import LearningMatchPair, LearningPointCheck

BATCH_SIZE = 5
VALID_SHUFFLE_MODES = ("original", "mix_questions", "mix_options", "mix_both")
_TAMIL_DISPLAY_KEYS = ["அ", "ஆ", "இ", "ஈ", "உ", "ஊ"]
_MATCH_ANSWER_LABELS = ("A", "B", "C", "D", "E")
_TAMIL_STOPWORDS = {
    "ஒரு", "மற்றும்", "என்பது", "ஆகும்", "எனப்படும்", "எனப்படுவர்", "எனலாம்", "என்று",
    "குறிக்கிறது", "குறிக்கும்", "உள்ள", "உடைய", "போன்ற", "அல்லது", "இதன்", "இவை",
    "இது", "இவர்", "அவர்", "கொண்ட", "மூலம்", "செய்யும்", "செய்து", "செய்ய", "படும்",
    "ஆகிய", "ஆகியவை", "அதன்", "தன்", "தம்", "பிற", "மற்ற", "எந்த", "அனைத்து",
    "பெறும்", "கொண்டு", "இருக்கும்", "பற்றி", "கொள்ள", "வகை", "கூறுகிறது", "ஆவார்",
    "அழைக்கப்படுகிறது", "அழைக்கப்படுகிறார்கள்", "உள்ளன", "வரும்", "தரும்", "செயல்முறை",
    "முறை", "செயல்படும்", "நடைபெறும்", "பயன்படுத்தப்படும்", "ஏற்படும்", "உருவாக்கப்பட்ட",
    "அடிப்படையில்", "பொறுத்து", "செய்வதற்கான", "போகும்",
}


def _strip_edge_punct(token: str) -> tuple[str, str, str]:
    m = re.match(r"^([.,;:!?()\[\]\"'•–—\-]*)(.*?)([.,;:!?()\[\]\"'•–—\-]*)$", token)
    if not m:
        return "", token, ""
    return m.group(1), m.group(2), m.group(3)


def _norm_answer_token(val: str) -> str:
    return re.sub(r"\s+", " ", val.strip())


_TAMIL_COMBINING_MARKS = frozenset(
    "\u0b82\u0bbe\u0bbf\u0bc0\u0bc1\u0bc2\u0bc6\u0bc7\u0bc8\u0bca\u0bcb\u0bcc\u0bcd\u0bd7"
)


def _tamil_clusters(word: str) -> list[str]:
    clusters: list[str] = []
    for ch in word:
        if clusters and ch in _TAMIL_COMBINING_MARKS:
            clusters[-1] += ch
        else:
            clusters.append(ch)
    return clusters


def _mask_tamil_word(word: str) -> str:
    cl = _tamil_clusters(word)
    n = len(cl)
    if n == 0:
        return ""
    if n <= 2:
        return cl[0] + "___"
    if n <= 4:
        return "".join(cl[:2]) + "___"
    head = max(2, n // 2)
    return "".join(cl[:head]) + "___" + cl[-1]


def _mask_clue_phrase(ans: str) -> str:
    words = ans.split()
    if not words:
        return ""
    if len(words) == 1:
        return _mask_tamil_word(words[0])
    if len(words) == 2:
        return f"{words[0]} {_mask_tamil_word(words[1])}"
    return f"{words[0]} ___ {words[-1]}"


def _build_interactive_hints(
    q: Question,
    ch: Chapter | None,
    interactive_spec: dict[str, Any],
) -> dict[str, Any]:
    """Builds easy-to-read Tamil context and partial word clues so students can spot the answer."""
    expected: list[str] = interactive_spec["expected_answers"]
    ch_label = f"Chapter {ch.chapter_number} – {ch.tamil_title}" if ch else "Selected Chapter"
    page_note = f", Page {q.source_page}" if q.source_page else ""

    clues: list[str] = []
    if interactive_spec["evaluation_mode"] == "unordered":
        summary = (
            f"Match these {len(expected)} points with the option boxes below "
            f"({ch_label}{page_note}):"
        )
        for item in sorted(expected):
            clues.append(_mask_clue_phrase(item))
    else:
        summary = (
            f"Use each sentence clue to place the matching option in order "
            f"({ch_label}{page_note}):"
        )
        segs = interactive_spec["segments"]
        for idx, ans in enumerate(expected):
            pos = next((s_idx for s_idx, s in enumerate(segs) if s.get("blank_index") == idx), -1)
            before = (
                " ".join(segs[pos - 1].get("content", "").split()[-2:])
                if pos > 0 and segs[pos - 1].get("type") == "text"
                else ""
            )
            after = (
                " ".join(segs[pos + 1].get("content", "").split()[:2])
                if pos != -1 and pos + 1 < len(segs) and segs[pos + 1].get("type") == "text"
                else ""
            )
            lead = f"... {before} " if before else ""
            tail = f" {after} ..." if after else ""
            clues.append(f"Blank #{idx + 1}: {lead}[ {_mask_tamil_word(ans)} ]{tail}".strip())

    return {"summary": summary, "clues": clues}


def _normalize_interactive_answer_lines(raw_ans: str, question_type: str) -> tuple[list[str], bool]:
    """
    Cleans textbook answers for interactive blank generation while preserving exact wording.
    Returns (lines, list_eligible). Markdown comparison tables and tree diagrams are
    flattened cleanly into non-pipe prose sentences with list_eligible=False.
    """
    raw_lines = [l.strip() for l in raw_ans.splitlines() if l.strip()]
    if not raw_lines:
        return [], False

    # Flatten Markdown comparison tables cleanly so no raw pipes leak into blank sentences
    if any(l.startswith("|") and l.endswith("|") for l in raw_lines):
        headers: list[str] = []
        rows: list[list[str]] = []
        for l in raw_lines:
            if not (l.startswith("|") and l.endswith("|")):
                continue
            if re.match(r"^\|[\s\-:|]+\|$", l):
                continue
            cells = [c.strip() for c in l[1:-1].split("|")]
            if not headers:
                headers = cells
            else:
                rows.append(cells)
        flat: list[str] = []
        for r in rows:
            if len(r) >= 3 and len(headers) >= 3:
                flat.append(f"{r[0]} - {headers[1]}: {r[1]}, {headers[2]}: {r[2]}")
            else:
                flat.append(" - ".join(r))
        return flat, False

    has_special_structure = False
    cleaned: list[str] = []
    for l in raw_lines:
        if l.startswith("[அமைப்புப்"):
            has_special_structure = True
            continue
        if "├──" in l or "└──" in l or "│" in l:
            has_special_structure = True
        item = re.sub(r"^[│├└─\s]+", "", l).strip()
        item = re.sub(r"^[•*▪►\-\s]+", "", item).strip()
        item = re.sub(r"^\d{1,2}\.\s*", "", item).strip()
        if not item:
            continue
        if item.endswith(":"):
            has_special_structure = True
        cleaned.append(item)

    max_list_items = 7 if question_type == "short" else 5
    list_eligible = (
        not has_special_structure
        and 3 <= len(cleaned) <= max_list_items
        and all(len(item) <= 65 and not item.endswith(":") for item in cleaned)
    )
    return cleaned, list_eligible


def _mask_tokens_sequence(text: str, *, exclude_cores: set[str] | None = None, max_words: int = 3) -> str:
    """Extracts key Tamil terms from text and masks them cleanly with ___ without exposing full phrases."""
    all_cores: list[str] = []
    content_cores: list[str] = []
    for tok in text.split():
        _, core, _ = _strip_edge_punct(tok)
        if not core or len(core) < 2 or core.isdigit() or any(c in core for c in ("•", "|", "├", "└", "─", "→")):
            continue
        all_cores.append(core)
        if core not in _TAMIL_STOPWORDS and not (exclude_cores and core in exclude_cores):
            content_cores.append(core)

    chosen = content_cores if len(content_cores) >= 2 else [c for c in all_cores if c not in _TAMIL_STOPWORDS] or all_cores
    if not chosen:
        return ""

    if len(chosen) == 1:
        return _mask_tamil_word(chosen[0])

    # Spread picks across start / middle / end of long sentences while keeping <= max_words
    if len(chosen) > max_words:
        if max_words == 3:
            picks = [chosen[0], chosen[len(chosen) // 2], chosen[-1]]
        else:
            picks = chosen[:max_words]
    else:
        picks = chosen
    return " ... ".join(_mask_tamil_word(word) for word in picks)


def _build_match_following_hint(q: Question, ch: Chapter | None) -> dict[str, Any]:
    """Builds a topic, answer-structure, and partially masked Tamil keyword hint for Match cards."""
    ch_label = f"அத்தியாயம் {ch.chapter_number} – {ch.tamil_title}" if ch else "பாடப் பகுதி"
    page_note = f" • பக்கம் {q.source_page}" if q.source_page else ""
    raw_ans = (q.answer_text or "").strip()

    raw_lines = [l.strip() for l in raw_ans.splitlines() if l.strip()]
    is_table = any(l.startswith("|") and l.endswith("|") for l in raw_lines)
    is_tree = "[அமைப்புப்" in raw_ans or "├──" in raw_ans or "└──" in raw_ans
    lines, _ = _normalize_interactive_answer_lines(raw_ans, q.question_type)

    if is_table:
        format_label = "அட்டவணை வேறுபாடு"
    elif is_tree:
        format_label = "அமைப்பு வரைபடம்"
    elif len(lines) >= 2:
        format_label = f"{len(lines)} முக்கியப் புள்ளிகள்"
    else:
        format_label = "விளக்க விடை"

    summary = f"{ch_label}{page_note} • {format_label}"
    q_cores = {_strip_edge_punct(tok)[1] for tok in (q.question_text or "").split() if _strip_edge_punct(tok)[1]}

    clues: list[str] = []
    if q.explanation and q.explanation.strip():
        clues.append(q.explanation.strip())

    if len(lines) >= 2:
        for idx, line in enumerate(lines[:3], start=1):
            masked = _mask_tokens_sequence(line, exclude_cores=q_cores if is_table else None, max_words=3)
            if masked:
                clues.append(f"புள்ளி {idx}: {masked}")
    elif lines:
        masked = _mask_tokens_sequence(lines[0], exclude_cores=q_cores, max_words=3)
        if masked:
            clues.append(f"குறிப்பு: {masked}")
    elif raw_ans:
        masked = _mask_tokens_sequence(raw_ans, exclude_cores=q_cores, max_words=3)
        if masked:
            clues.append(f"குறிப்பு: {masked}")

    if not clues:
        clues.append(f"அத்தியாயம் {ch.chapter_number if ch else ''} பாடக் கருத்தை நினைவுகூரவும்".strip())

    return {"summary": summary, "clues": clues}


def _get_distractor_pools(db: Session, question_type: str = "very_short") -> tuple[list[str], list[str]]:
    """Collects verified real Tamil list items & keywords for authentic distractors."""
    rows = db.scalars(
        select(Question.answer_text).where(
            Question.question_type == question_type,
            Question.is_published.is_(True),
            Question.is_verified.is_(True),
        )
    ).all()
    list_pool: list[str] = []
    word_pool: list[str] = []
    seen_list: set[str] = set()
    seen_words: set[str] = set()

    for ans in rows:
        if not ans:
            continue
        lines, is_list = _normalize_interactive_answer_lines(ans, question_type)
        if not lines:
            continue
        if is_list:
            for l in lines:
                if len(l) >= 3 and l not in seen_list:
                    seen_list.add(l)
                    list_pool.append(l)
        else:
            for tok in " ".join(lines).split():
                _, core, _ = _strip_edge_punct(tok)
                if (
                    len(core) >= 5
                    and core not in _TAMIL_STOPWORDS
                    and core not in seen_words
                    and not any(ch in core for ch in ("•", "|", "├", "└", "─", "→"))
                    and not core.isdigit()
                ):
                    seen_words.add(core)
                    word_pool.append(core)
    return list_pool, word_pool


def _build_interactive_2m_spec(
    db: Session,
    q: Question,
    distractor_pools: tuple[list[str], list[str]] | None = None,
) -> dict[str, Any] | None:
    """
    Converts suitable 2-mark (`very_short`) and 3-mark (`short`) questions into interactive
    click-to-select & click-to-place blanks while letting very short 1-word items
    gracefully fall back to the ordinary descriptive input interface.
    """
    if q.question_type not in ("very_short", "short") or not q.answer_text or not q.answer_text.strip():
        return None

    ans = q.answer_text.strip()
    lines, is_list = _normalize_interactive_answer_lines(ans, q.question_type)
    if not lines:
        return None

    if distractor_pools is None:
        distractor_pools = _get_distractor_pools(db, q.question_type)
    list_pool, word_pool = distractor_pools
    rng = random.Random(f"i2m_dist:{q.id}")

    # Mode 1: Bulleted multi-item lists (3 to 5 for 2M, 3 to 7 for 3M -> unordered blank slots)
    if is_list:
        expected = lines
        segments = [{"type": "list_item", "blank_index": i} for i in range(len(lines))]
        used_norm = {_norm_answer_token(x) for x in expected}
        q_norm = _norm_answer_token(q.question_text or "")
        candidates = [d for d in list_pool if _norm_answer_token(d) not in used_norm and d not in q_norm]
        rng.shuffle(candidates)
        dist_count = 3 if len(expected) >= 5 else 2
        distractors = candidates[:dist_count]
        return {
            "template_kind": "list",
            "evaluation_mode": "unordered",
            "segments": segments,
            "expected_answers": expected,
            "raw_options": expected + distractors,
        }

    # Mode 2: Definition / sentence fill-in-the-blank (2-4 blanks selected from key terms)
    text = " ".join(lines)
    words = [w for w in text.split(" ") if w]
    q_words = {_strip_edge_punct(qw)[1] for qw in (q.question_text or "").split()}

    candidates_scored: list[tuple[int, int, str]] = []
    for wi, tok in enumerate(words):
        _, core, _ = _strip_edge_punct(tok)
        if (
            len(core) >= 4
            and core not in _TAMIL_STOPWORDS
            and core not in q_words
            and not core.startswith("-")
            and not any(ch in core for ch in ("•", "|", "├", "└", "─", "→"))
            and not core.isdigit()
        ):
            candidates_scored.append((len(core), wi, core))

    # Prefer longer meaningful terms while maintaining at least 2-word spacing
    candidates_scored.sort(key=lambda item: (-item[0], item[1]))
    if q.question_type == "short":
        desired_blanks = 4 if len(words) >= 18 else (3 if len(words) >= 10 else 2)
    else:
        desired_blanks = 3 if len(words) >= 12 else 2
    selected: list[tuple[int, str]] = []
    for _, wi, core in candidates_scored:
        if all(abs(wi - sel_wi) >= 2 and core != sel_core for sel_wi, sel_core in selected):
            selected.append((wi, core))
        if len(selected) >= desired_blanks:
            break

    # Fallback Pass 2: For compact proverbs/definitions (<2 spaced blanks), allow adjacent distinct keywords
    if len(selected) < 2:
        for _, wi, core in candidates_scored:
            if all(wi != sel_wi and core != sel_core for sel_wi, sel_core in selected):
                selected.append((wi, core))
            if len(selected) >= 2:
                break

    # Fallback Pass 3: Ensure 1-word answers or q-word-heavy answers still produce at least 1 interactive blank
    if not selected:
        fallback_scored: list[tuple[int, int, int, str]] = []
        for wi, tok in enumerate(words):
            _, core, _ = _strip_edge_punct(tok)
            if (
                len(core) >= 2
                and not core.startswith("-")
                and not any(ch in core for ch in ("•", "|", "├", "└", "─", "→"))
                and not core.isdigit()
            ):
                not_q = 1 if core not in q_words else 0
                not_stop = 1 if core not in _TAMIL_STOPWORDS else 0
                fallback_scored.append((not_q, not_stop, len(core), -wi, wi, core))
        fallback_scored.sort(reverse=True)
        if fallback_scored:
            best = fallback_scored[0]
            selected.append((best[4], best[5]))

    if not selected:
        return None

    selected.sort(key=lambda x: x[0])
    chosen_map = {wi: (b_idx, core) for b_idx, (wi, core) in enumerate(selected)}
    expected = [core for _, core in selected]

    segments: list[dict[str, Any]] = []
    buf: list[str] = []
    for wi, tok in enumerate(words):
        if wi in chosen_map:
            b_idx, _ = chosen_map[wi]
            pre, _, suf = _strip_edge_punct(tok)
            if pre:
                buf.append(pre)
            if buf:
                segments.append({"type": "text", "content": " ".join(buf)})
                buf = []
            segments.append({"type": "blank", "blank_index": b_idx})
            if suf:
                buf.append(suf)
        else:
            buf.append(tok)
    if buf:
        segments.append({"type": "text", "content": " ".join(buf)})

    used_words = {_norm_answer_token(x) for x in expected} | {
        _strip_edge_punct(w)[1] for w in words
    } | q_words
    dist_cands = [w for w in word_pool if _norm_answer_token(w) not in used_words]
    rng.shuffle(dist_cands)
    dist_count = 3 if (len(expected) == 1 or len(expected) >= 4) else 2
    distractors = dist_cands[:dist_count]

    return {
        "template_kind": "sentence",
        "evaluation_mode": "ordered",
        "segments": segments,
        "expected_answers": expected,
        "raw_options": expected + distractors,
    }


def _get_ordered_mcq_options(
    q: Question,
    session_id: str | None = None,
    shuffle_mode: str = "original",
) -> list[dict[str, Any]] | None:
    if not q.options:
        return None
    opts = [dict(o) for o in q.options]
    if session_id and shuffle_mode in ("mix_options", "mix_both"):
        random.Random(f"{session_id}:{q.id}:mcq").shuffle(opts)
    for idx, opt in enumerate(opts):
        opt["display_key"] = _TAMIL_DISPLAY_KEYS[idx] if idx < len(_TAMIL_DISPLAY_KEYS) else opt.get("key")
    return opts


def _get_batch_ids(question_order: list[str], batch_number: int) -> list[str]:
    start = (batch_number - 1) * BATCH_SIZE
    return question_order[start : start + BATCH_SIZE]


def _total_batches(question_order: list[str]) -> int:
    if not question_order:
        return 0
    return (len(question_order) + BATCH_SIZE - 1) // BATCH_SIZE


def split_answer_into_points(answer_text: str | None, question_type: str) -> list[str]:
    """
    Formats 2-mark (`very_short`) and 3-mark (`short`) textbook answers for oral checking:
    - If the answer is 1 line, 2 lines, or a paragraph (not a multi-point list), preserves the
      original line(s) intact without slicing them into fragments.
    - If the answer has bullet/list points (3+ items or comparison table), returns 3 to 4
      checkable points based on answer size.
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

    # Single-line, two-line, or paragraph answers: keep exact intact lines (never chop sentences)
    if len(cleaned_lines) <= 2:
        return cleaned_lines

    # Multi-point answers with 3 or 4 natural points: return directly
    if len(cleaned_lines) <= 4:
        return cleaned_lines

    # Multi-point answers with 5+ items: group consecutively into 4 checkable points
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


def serialize_learning_question(
    q: Question,
    ch: Chapter | None,
    session_id: str | None = None,
    shuffle_mode: str = "original",
    learning_mode: str = "standard",
    interactive_spec: dict[str, Any] | None = None,
) -> dict[str, Any]:
    interactive_payload = None
    if learning_mode == "interactive_2m" and interactive_spec:
        raw_opts = list(interactive_spec["raw_options"])
        if shuffle_mode in ("mix_options", "mix_both") and session_id:
            random.Random(f"{session_id}:{q.id}:chips").shuffle(raw_opts)
        else:
            raw_opts.sort()
        interactive_payload = {
            "template_kind": interactive_spec["template_kind"],
            "evaluation_mode": interactive_spec["evaluation_mode"],
            "segments": interactive_spec["segments"],
            "blank_count": len(interactive_spec["expected_answers"]),
            "options": [{"id": f"chip_{idx}", "text": txt} for idx, txt in enumerate(raw_opts)],
            "hints": _build_interactive_hints(q, ch, interactive_spec),
        }

    return {
        "id": q.id,
        "chapter_id": q.chapter_id,
        "chapter_number": ch.chapter_number if ch else None,
        "chapter_title": ch.tamil_title if ch else "",
        "question_number": q.question_number,
        "question_type": q.question_type,
        "marks": q.marks,
        "question_text": q.question_text,
        "options": _get_ordered_mcq_options(q, session_id=session_id, shuffle_mode=shuffle_mode),
        "answer_points": (
            split_answer_into_points(q.answer_text, q.question_type)
            if q.question_type in ("very_short", "short") and learning_mode != "interactive_2m"
            else None
        ),
        "easy_answer_text": (
            get_easy_note_for_question(
                ch.chapter_number if ch else None,
                q.question_type,
                q.question_number,
            )
            if learning_mode == "interactive_2m"
            else None
        ),
        "reading_answer_text": q.answer_text if learning_mode == "interactive_2m" else None,
        "interactive_2m": interactive_payload,
        "source_page": q.source_page,
        "is_verified": q.is_verified,
        "needs_review": q.needs_review,
        "review_note": q.review_note,
    }


def build_learning_session_summary(db: Session, session: LearningSession) -> dict[str, Any]:
    """Return lightweight metadata and progress counters for a learning session."""
    total_q = len(session.question_order or [])
    total_b = _total_batches(session.question_order or [])
    batch_state = session.batch_state or {}
    flow = batch_state.get("flow", "batch_5")
    shuffle_mode = batch_state.get("shuffle_mode", "original")

    chapter_title = "All Chapters"
    if session.chapter_id:
        ch = db.get(Chapter, session.chapter_id)
        if ch:
            chapter_title = f"Chapter {ch.chapter_number} – {ch.tamil_title}"
    elif session.chapter_ids and len(session.chapter_ids) > 1:
        chapter_title = f"{len(session.chapter_ids)} Chapters Selected"

    round_number = int(batch_state.get("round_number", session.current_batch or 1))
    round_q_ids = list(batch_state.get("round_question_ids", session.question_order or []))
    remaining_in_round = list(batch_state.get("remaining_in_round", []))
    round_wrong_ids = list(batch_state.get("round_wrong_ids", []))
    round_total = len(round_q_ids)
    if flow == "mcq_rounds":
        if session.session_status == "completed" or session.current_question_id is None:
            round_answered = round_total
            round_current_index = round_total
        else:
            round_answered = max(0, round_total - len(remaining_in_round) - 1)
            round_current_index = min(round_total, round_answered + 1)
        round_wrong_count = len(round_wrong_ids)
        round_correct_count = max(0, round_answered - round_wrong_count)
    else:
        round_answered = 0
        round_current_index = 0
        round_wrong_count = 0
        round_correct_count = 0

    completed_count = len(session.completed_questions or [])
    return {
        "id": session.id,
        "chapter_title": chapter_title,
        "question_types": list(session.question_types or []),
        "mode": session.mode,
        "shuffle_mode": shuffle_mode,
        "learning_flow": flow,
        "total_questions": total_q,
        "total_batches": total_b,
        "current_batch": session.current_batch,
        "round_number": round_number,
        "round_total_questions": round_total,
        "round_answered_count": round_answered,
        "round_current_index": round_current_index,
        "round_correct_count": round_correct_count,
        "round_wrong_count": round_wrong_count,
        "retry_queue_count": len(session.retry_queue or []),
        "completed_count": completed_count,
        "progress_percent": round((completed_count / total_q) * 100, 1) if total_q else 0.0,
    }


def _create_pending_batch_match(
    batch_number: int,
    round_q_ids: list[str],
    batch_ids: list[str] | None = None,
    round_number: int = 1,
) -> dict[str, Any]:
    """Generate a freshly shuffled matching challenge for the given batch/retry subset."""
    shuffled_ids = list(round_q_ids)
    # Ensure at least 2 shuffled answer choices when retrying a single missed question from a multi-question batch
    if len(round_q_ids) == 1 and batch_ids and len(batch_ids) > 1:
        decoys = [qid for qid in batch_ids if qid not in round_q_ids]
        random.shuffle(decoys)
        shuffled_ids.extend(decoys[:2])

    if len(shuffled_ids) > 1:
        for _ in range(12):
            random.shuffle(shuffled_ids)
            if shuffled_ids[: len(round_q_ids)] != round_q_ids:
                break

    return {
        "batch_number": batch_number,
        "round_number": round_number,
        "question_ids": list(round_q_ids),
        "matched_qids": [],
        "matched_pairs": {},
        "wrong_qids": [],
        "wrong_attempts_count": 0,
        "total_match_attempts": 0,
        "options": [
            {"answer_key": f"M{idx}", "source_question_id": qid}
            for idx, qid in enumerate(shuffled_ids)
        ],
        "match_attempts": 0,
    }


def _serialize_pending_batch_match(db: Session, raw: dict[str, Any] | None) -> dict[str, Any] | None:
    """Serialize batch matching challenge without exposing which answer belongs to which question."""
    if not raw:
        return None
    q_ids = list(raw.get("question_ids") or [])
    options_meta = list(raw.get("options") or [])
    matched_qids = set(raw.get("matched_qids") or [])
    matched_pairs = dict(raw.get("matched_pairs") or {})
    matched_answer_keys = set(matched_pairs.values())
    wrong_qids = list(raw.get("wrong_qids") or [])

    all_needed = list(dict.fromkeys(q_ids + [o["source_question_id"] for o in options_meta]))
    if not all_needed:
        return None

    q_map = {
        q.id: q
        for q in db.scalars(select(Question).where(Question.id.in_(all_needed))).all()
    }
    ch_ids = list({q.chapter_id for q in q_map.values()})
    ch_map = {
        ch.id: ch
        for ch in db.scalars(select(Chapter).where(Chapter.id.in_(ch_ids))).all()
    } if ch_ids else {}

    questions_payload = []
    for idx, qid in enumerate(q_ids):
        q = q_map.get(qid)
        if not q:
            continue
        ch = ch_map.get(q.chapter_id)
        questions_payload.append({
            "question_id": q.id,
            "order_in_batch": idx + 1,
            "chapter_number": ch.chapter_number if ch else None,
            "question_number": q.question_number,
            "question_type": q.question_type,
            "marks": q.marks,
            "question_text": q.question_text,
            "is_matched": q.id in matched_qids,
            "matched_answer_key": matched_pairs.get(q.id),
            "hint": _build_match_following_hint(q, ch),
        })

    answers_payload = []
    for idx, opt in enumerate(options_meta):
        src_q = q_map.get(opt["source_question_id"])
        ans_key = opt["answer_key"]
        answers_payload.append({
            "answer_key": ans_key,
            "label": _MATCH_ANSWER_LABELS[idx] if idx < len(_MATCH_ANSWER_LABELS) else str(idx + 1),
            "answer_text": src_q.answer_text if src_q and src_q.answer_text else "",
            "is_matched": ans_key in matched_answer_keys,
        })

    return {
        "batch_number": int(raw.get("batch_number", 1)),
        "round_number": int(raw.get("round_number", 1)),
        "total_pairs": len(questions_payload),
        "matched_count": len(matched_qids),
        "matched_qids": list(raw.get("matched_qids") or []),
        "matched_answer_keys": list(matched_answer_keys),
        "wrong_qids": wrong_qids,
        "wrong_attempts_count": int(raw.get("wrong_attempts_count", raw.get("match_attempts", 0))),
        "total_match_attempts": int(raw.get("total_match_attempts", 0)),
        "match_attempts": int(raw.get("match_attempts", 0)),
        "questions": questions_payload,
        "shuffled_answers": answers_payload,
    }


def serialize_session_state(db: Session, session: LearningSession) -> dict[str, Any]:
    summary = build_learning_session_summary(db, session)
    batch_state = session.batch_state or {}
    batch_ids = _get_batch_ids(session.question_order or [], session.current_batch)

    current_q_payload = None
    if session.current_question_id:
        q = db.get(Question, session.current_question_id)
        if q:
            ch = db.get(Chapter, q.chapter_id)
            spec = _build_interactive_2m_spec(db, q) if session.mode == "interactive_2m" else None
            current_q_payload = serialize_learning_question(
                q,
                ch,
                session_id=session.id,
                shuffle_mode=summary["shuffle_mode"],
                learning_mode=session.mode,
                interactive_spec=spec,
            )

    completed_in_batch = [qid for qid in batch_ids if qid in (session.completed_questions or [])]
    pending_match = (
        _serialize_pending_batch_match(db, batch_state.get("pending_batch_match"))
        if session.mode in ("interactive_2m", "match_following")
        else None
    )

    return {
        "id": session.id,
        "user_id": session.user_id,
        "chapter_id": session.chapter_id,
        "chapter_ids": session.chapter_ids,
        "chapter_title": summary["chapter_title"],
        "question_types": session.question_types,
        "mode": session.mode,
        "shuffle_mode": summary["shuffle_mode"],
        "learning_flow": summary["learning_flow"],
        "session_status": session.session_status,
        "total_questions": summary["total_questions"],
        "total_batches": summary["total_batches"],
        "batch_size": BATCH_SIZE,
        "current_batch": session.current_batch,
        "batch_question_ids": batch_ids,
        "batch_completed_ids": completed_in_batch,
        "in_retry_phase": bool(batch_state.get("in_retry_phase", False)),
        "pending_batch_match": pending_match,
        "round_number": summary["round_number"],
        "round_total_questions": summary["round_total_questions"],
        "round_answered_count": summary["round_answered_count"],
        "round_current_index": summary["round_current_index"],
        "round_correct_count": summary["round_correct_count"],
        "round_wrong_count": summary["round_wrong_count"],
        "pending_round_summary": batch_state.get("pending_round_summary"),
        "retry_queue": list(session.retry_queue or []),
        "completed_questions": list(session.completed_questions or []),
        "completed_count": summary["completed_count"],
        "first_attempt_correct_count": len(session.first_attempt_correct or []),
        "required_retry_count": len(session.required_retry_questions or []),
        "total_attempts": session.total_attempts,
        "progress_percent": summary["progress_percent"],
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
    shuffle_mode: str = "original",
    restart: bool = False,
    only_question_ids: list[str] | None = None,
    match_decoy_pool_ids: list[str] | None = None,
) -> dict[str, Any]:
    if shuffle_mode not in VALID_SHUFFLE_MODES:
        shuffle_mode = "original"
    if mode == "interactive":
        mode = "interactive_2m"

    if mode in ("interactive_2m", "match_following"):
        default_all = {"mcq", "very_short", "short", "long"}
        if not question_types or set(question_types) == default_all:
            effective_types = ["very_short"]
        else:
            effective_types = [t for t in question_types if t in ("very_short", "short")]
            if not effective_types:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Interactive and Match practice support 2-mark and 3-mark questions only.",
                )
    else:
        effective_types = question_types
    target_chapter_ids = list(dict.fromkeys([c for c in ([chapter_id] if chapter_id else []) + chapter_ids if c]))
    single_chapter_id = target_chapter_ids[0] if len(target_chapter_ids) == 1 else None

    # Build eligible query up front so any reused session can also be validated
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
            Question.is_verified.is_(True),
            Chapter.is_published.is_(True),
            or_(
                Question.question_type != "mcq",
                Question.correct_answer.is_not(None),
            ),
        )
    )
    if target_chapter_ids and not only_question_ids:
        stmt = stmt.where(Question.chapter_id.in_(target_chapter_ids))
    if effective_types:
        stmt = stmt.where(Question.question_type.in_(effective_types))
    if only_question_ids is not None:
        if not only_question_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No incorrect questions found to retry.",
            )
        stmt = stmt.where(Question.id.in_(only_question_ids))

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

    eligible_id_set = {q.id for q in questions}
    expected_flow = "batch_5"
    ensure_postgres_mode_constraints(db.get_bind())

    # Apply requested ordering: Original textbook order OR randomized question order
    if shuffle_mode in ("mix_questions", "mix_both"):
        random.shuffle(questions)
    else:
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
            return (
                ch_order_map.get(q.chapter_id, 999),
                type_rank.get(q.question_type, 9),
                qnum,
                str(q.question_number),
            )

        questions.sort(key=sort_key)

    q_order = [q.id for q in questions]
    batch_1 = _get_batch_ids(q_order, 1)

    if expected_flow == "mcq_rounds":
        initial_batch_state: dict[str, Any] = {
            "flow": "mcq_rounds",
            "shuffle_mode": shuffle_mode,
            "round_number": 1,
            "round_question_ids": q_order,
            "remaining_in_round": q_order[1:],
            "round_wrong_ids": [],
            "pending_round_summary": None,
        }
    elif mode == "match_following":
        initial_batch_state = {
            "flow": "batch_5",
            "shuffle_mode": shuffle_mode,
            "remaining_initial": [],
            "in_retry_phase": False,
            "completed_match_batches": [],
            "decoy_pool_ids": list(match_decoy_pool_ids) if match_decoy_pool_ids else None,
            "pending_batch_match": _create_pending_batch_match(
                1,
                batch_1,
                batch_ids=match_decoy_pool_ids or batch_1,
            ),
        }
    else:
        initial_batch_state = {
            "flow": "batch_5",
            "shuffle_mode": shuffle_mode,
            "remaining_initial": batch_1[1:],
            "in_retry_phase": False,
        }

    for attempt in range(2):
        # Reuse unfinished session only if the student has already answered at least one
        # question in it, and chapters/types/mode/shuffle_mode/flow all match.
        if (
            not restart
            and only_question_ids is None
            and mode in ("standard", "interactive_2m", "match_following")
        ):
            existing_q = select(LearningSession).where(
                LearningSession.user_id == user_id,
                LearningSession.session_status == "in_progress",
                LearningSession.mode == mode,
            ).order_by(LearningSession.updated_at.desc())
            for sess in db.scalars(existing_q).all():
                if (
                    sorted(sess.chapter_ids or []) == sorted(target_chapter_ids)
                    and sorted(sess.question_types or []) == sorted(effective_types)
                ):
                    order_ids = list(sess.question_order or [])
                    sess_state = sess.batch_state or {}
                    sess_flow = sess_state.get("flow", "batch_5")
                    sess_shuffle = sess_state.get("shuffle_mode", "original")
                    if (
                        (sess.total_attempts or 0) > 0
                        and set(order_ids) == eligible_id_set
                        and sess_flow == expected_flow
                        and sess_shuffle == shuffle_mode
                    ):
                        return serialize_session_state(db, sess)
                    sess.session_status = "abandoned"

        # Mark previous matching in-progress session as abandoned on explicit restart
        if restart and only_question_ids is None:
            prev_q = select(LearningSession).where(
                LearningSession.user_id == user_id,
                LearningSession.session_status == "in_progress",
            )
            for sess in db.scalars(prev_q).all():
                if (
                    sess.mode == mode
                    and sorted(sess.chapter_ids or []) == sorted(target_chapter_ids)
                    and sorted(sess.question_types or []) == sorted(effective_types)
                ):
                    sess.session_status = "abandoned"

        session = LearningSession(
            user_id=user_id,
            chapter_id=single_chapter_id,
            chapter_ids=target_chapter_ids,
            question_types=effective_types,
            mode=mode,
            question_order=q_order,
            current_question_id=(
                None
                if mode == "match_following"
                else (q_order[0] if expected_flow == "mcq_rounds" else batch_1[0])
            ),
            current_batch=1,
            retry_queue=[],
            completed_questions=[],
            first_attempt_correct=[],
            required_retry_questions=[],
            batch_state=initial_batch_state,
            total_attempts=0,
            version=1,
            session_status="in_progress",
        )
        db.add(session)
        try:
            db.commit()
            db.refresh(session)
            return serialize_session_state(db, session)
        except IntegrityError as exc:
            db.rollback()
            err_msg = str(exc).lower()
            if attempt == 0 and ("check" in err_msg or "learning_sessions" in err_msg) and ensure_postgres_mode_constraints(
                db.get_bind(), force=True
            ):
                continue
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Database constraint prevented starting this learning mode. Please run supabase/migrations/004_allow_match_modes.sql.",
            ) from exc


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


def _build_mcq_wrong_preview(db: Session, wrong_ids: list[str]) -> list[dict[str, Any]]:
    if not wrong_ids:
        return []
    q_rows = db.execute(
        select(Question.id, Question.chapter_id, Question.question_number, Question.question_text)
        .where(Question.id.in_(wrong_ids))
    ).all()
    q_map = {row.id: row for row in q_rows}
    ch_map = {
        row.id: row.chapter_number
        for row in db.execute(select(Chapter.id, Chapter.chapter_number)).all()
    }
    previews: list[dict[str, Any]] = []
    for qid in wrong_ids:
        row = q_map.get(qid)
        if not row:
            continue
        previews.append({
            "question_id": qid,
            "chapter_number": ch_map.get(row.chapter_id),
            "question_number": row.question_number,
            "question_text": row.question_text,
        })
    return previews


def _submit_mcq_round_step(
    db: Session,
    session: LearningSession,
    user_id: str,
    question: Question,
    selected_answer: str,
    self_assessed_correct: bool | None,
) -> dict[str, Any]:
    """
    Executes Round-by-Round MCQ mastery:
    - Round 1 covers all MCQs in the session.
    - Wrong answers accumulate into `round_wrong_ids`.
    - Once all questions in the round are answered, only wrong questions repeat
      (shuffled) in Round 2, Round 3, ... until zero wrong answers remain (100% accuracy).
    """
    batch_state = dict(session.batch_state or {})
    round_num = int(batch_state.get("round_number", session.current_batch or 1))
    round_q_ids = list(batch_state.get("round_question_ids", session.question_order or []))
    remaining_in_round = [qid for qid in batch_state.get("remaining_in_round", []) if qid != question.id]

    if question.id not in round_q_ids or (
        question.id != session.current_question_id and question.id not in batch_state.get("remaining_in_round", [])
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please answer the current question in this round before advancing.",
        )

    if question.correct_answer is None:
        is_correct = bool(self_assessed_correct) if self_assessed_correct is not None else True
    else:
        is_correct = selected_answer.strip() == question.correct_answer.strip()

    prev_attempts = db.scalars(
        select(LearningAttempt.id).where(
            LearningAttempt.session_id == session.id,
            LearningAttempt.question_id == question.id,
        )
    ).all()
    attempt_number = len(prev_attempts) + 1

    db.add(
        LearningAttempt(
            user_id=user_id,
            session_id=session.id,
            question_id=question.id,
            selected_answer=selected_answer,
            is_correct=is_correct,
            attempt_number=attempt_number,
        )
    )

    if (session.batch_state or {}).get("pending_batch_match"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complete the Match the Correct Answer activity for the current batch before continuing.",
        )

    q_order = list(session.question_order or [])
    completed = list(session.completed_questions or [])
    first_correct = list(session.first_attempt_correct or [])
    required_retry = list(session.required_retry_questions or [])
    round_wrong_ids = list(batch_state.get("round_wrong_ids", []))

    if is_correct:
        if question.id not in completed:
            completed.append(question.id)
        if attempt_number == 1 and question.id not in required_retry and question.id not in first_correct:
            first_correct.append(question.id)
        round_wrong_ids = [qid for qid in round_wrong_ids if qid != question.id]
    else:
        if question.id not in required_retry:
            required_retry.append(question.id)
        if question.id not in round_wrong_ids:
            round_wrong_ids.append(question.id)

    round_summary: dict[str, Any] | None = None
    if remaining_in_round:
        next_question_id: str | None = remaining_in_round[0]
        next_remaining = remaining_in_round[1:]
        next_round_num = round_num
        next_round_q_ids = round_q_ids
        next_wrong_ids = round_wrong_ids
        pending_summary = None
        session.retry_queue = list(round_wrong_ids)
    else:
        # Completed every question in this round — build scorecard & schedule next round if wrong > 0
        total_in_round = len(round_q_ids)
        wrong_count = len(round_wrong_ids)
        correct_count = max(0, total_in_round - wrong_count)
        overall_total = len(q_order)
        round_summary = {
            "round_number": round_num,
            "total_in_round": total_in_round,
            "correct_in_round": correct_count,
            "wrong_in_round": wrong_count,
            "overall_completed": len(completed),
            "overall_total": overall_total,
            "accuracy_percent": round((len(completed) / overall_total) * 100, 1) if overall_total else 0.0,
            "wrong_questions": _build_mcq_wrong_preview(db, round_wrong_ids),
            "next_round_number": None,
            "next_round_count": 0,
            "session_completed": False,
        }

        if round_wrong_ids:
            next_round_num = round_num + 1
            next_round_q_ids = list(round_wrong_ids)
            random.shuffle(next_round_q_ids)
            session.current_batch = next_round_num
            next_question_id = next_round_q_ids[0]
            next_remaining = next_round_q_ids[1:]
            next_wrong_ids = []
            session.retry_queue = list(next_round_q_ids)
            round_summary["next_round_number"] = next_round_num
            round_summary["next_round_count"] = len(next_round_q_ids)
            pending_summary = round_summary
        else:
            session.session_status = "completed"
            session.retry_queue = []
            next_question_id = None
            next_round_num = round_num
            next_round_q_ids = round_q_ids
            next_remaining = []
            next_wrong_ids = []
            round_summary["session_completed"] = True
            pending_summary = None

    session.completed_questions = completed
    session.first_attempt_correct = first_correct
    session.required_retry_questions = required_retry
    session.batch_state = {
        "flow": "mcq_rounds",
        "shuffle_mode": batch_state.get("shuffle_mode", "original"),
        "round_number": next_round_num,
        "round_question_ids": next_round_q_ids,
        "remaining_in_round": next_remaining,
        "round_wrong_ids": next_wrong_ids,
        "pending_round_summary": pending_summary,
    }
    session.current_question_id = next_question_id
    session.total_attempts = (session.total_attempts or 0) + 1
    session.version = (session.version or 1) + 1
    session.updated_at = utcnow()

    db.commit()
    db.refresh(session)

    explanation = question.explanation
    if not is_correct and question.correct_answer and not explanation:
        ordered_opts = _get_ordered_mcq_options(
            question,
            session_id=session.id,
            shuffle_mode=batch_state.get("shuffle_mode", "original"),
        ) or []
        matched = next((opt for opt in ordered_opts if opt.get("key") == question.correct_answer), None)
        shown_key = matched.get("display_key") if matched else question.correct_answer
        correct_opt = matched.get("text") if matched else (question.answer_text or "")
        explanation = (
            f"Your selected option is incorrect. According to the source study material, "
            f"the correct answer is: {shown_key}). {correct_opt}"
        )

    return {
        "is_correct": is_correct,
        "attempt_number": attempt_number,
        "correct_answer": question.correct_answer,
        "answer_text": question.answer_text,
        "explanation": explanation,
        "interactive_feedback": None,
        "added_to_retry_queue": not is_correct,
        "batch_completed": None,
        "batch_unlocked_next": False,
        "session_completed": session.session_status == "completed",
        "batch_summary": None,
        "round_summary": round_summary,
        "session": serialize_session_state(db, session),
    }


def acknowledge_mcq_round_summary(db: Session, user_id: str, session_id: str) -> dict[str, Any]:
    session = db.get(LearningSession, session_id)
    if not session or session.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")

    batch_state = dict(session.batch_state or {})
    if batch_state.get("pending_round_summary") is not None:
        batch_state["pending_round_summary"] = None
        session.batch_state = batch_state
        session.updated_at = utcnow()
        db.commit()
        db.refresh(session)

    return serialize_session_state(db, session)


def submit_learning_answer(
    db: Session,
    user_id: str,
    session_id: str,
    question_id: str,
    selected_answer: str = "",
    self_assessed_correct: bool | None = None,
    point_checks: list[LearningPointCheck] | None = None,
    interactive_answers: list[str] | None = None,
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

    if (session.batch_state or {}).get("flow") == "mcq_rounds":
        return _submit_mcq_round_step(
            db=db,
            session=session,
            user_id=user_id,
            question=question,
            selected_answer=selected_answer,
            self_assessed_correct=self_assessed_correct,
        )

    if (session.batch_state or {}).get("pending_batch_match"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complete the Match the Correct Answer activity for the current batch before continuing.",
        )

    q_order = list(session.question_order or [])
    batch_number_before = session.current_batch
    batch_ids = _get_batch_ids(q_order, batch_number_before)
    if question_id not in batch_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complete the current batch of 5 questions before moving to the next batch.",
        )

    stored_selected_answer = selected_answer
    interactive_feedback_explanation: str | None = None
    interactive_feedback_detail: dict[str, Any] | None = None
    # Evaluate answer
    if interactive_answers is not None:
        spec = _build_interactive_2m_spec(db, question)
        if not spec:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Interactive blanks not configured for this question.")
        expected = spec["expected_answers"]
        cleaned_placed = [_norm_answer_token(x) for x in interactive_answers]
        if len(cleaned_placed) != len(expected) or any(not x for x in cleaned_placed):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please fill all blank boxes before submitting.")
        if spec["evaluation_mode"] == "unordered":
            exp_norms = [_norm_answer_token(e) for e in expected]
            is_correct = Counter(cleaned_placed) == Counter(exp_norms)
            rem_map = Counter(exp_norms)
            correct_picks: list[str] = []
            wrong_picks: list[str] = []
            for p in cleaned_placed:
                if rem_map[p] > 0:
                    correct_picks.append(p)
                    rem_map[p] -= 1
                else:
                    wrong_picks.append(p)
            missing_counts = Counter(exp_norms) - Counter(correct_picks)
            missing_expected: list[str] = []
            for e in expected:
                en = _norm_answer_token(e)
                if missing_counts[en] > 0:
                    missing_expected.append(e)
                    missing_counts[en] -= 1
            interactive_feedback_detail = {
                "evaluation_mode": "unordered",
                "is_correct": is_correct,
                "correct_picks": correct_picks,
                "wrong_picks": wrong_picks,
                "missing_expected": missing_expected,
            }
            if not is_correct:
                parts: list[str] = []
                if wrong_picks:
                    parts.append("Wrong choices selected: " + ", ".join(f'"{w}"' for w in wrong_picks))
                if missing_expected:
                    parts.append("Missing correct points: " + ", ".join(f'"{m}"' for m in missing_expected))
                interactive_feedback_explanation = " • ".join(parts)
        else:
            blank_items = []
            mistakes = []
            for idx, (placed_val, exp_val) in enumerate(zip(cleaned_placed, expected)):
                matched = placed_val == _norm_answer_token(exp_val)
                blank_items.append(
                    {
                        "blank_number": idx + 1,
                        "placed": placed_val,
                        "expected": exp_val,
                        "is_correct": matched,
                    }
                )
                if not matched:
                    mistakes.append(f'Blank #{idx + 1}: placed "{placed_val}", should be "{exp_val}"')
            is_correct = len(mistakes) == 0
            interactive_feedback_detail = {
                "evaluation_mode": "ordered",
                "is_correct": is_correct,
                "items": blank_items,
            }
            if not is_correct:
                interactive_feedback_explanation = (
                    f"{len(mistakes)} of {len(expected)} blank(s) incorrect — " + "; ".join(mistakes)
                )
        stored_selected_answer = json.dumps(
            {
                "mode": "interactive_2m",
                "evaluation_mode": spec["evaluation_mode"],
                "placed_answers": cleaned_placed,
                "expected_answers": expected,
            },
            ensure_ascii=False,
        )
    elif point_checks is not None and len(point_checks) > 0:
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
    pending_batch_match_raw = batch_state.get("pending_batch_match")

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
    next_batch_state: dict[str, Any] = {
        "flow": batch_state.get("flow", "batch_5"),
        "shuffle_mode": batch_state.get("shuffle_mode", "original"),
        "remaining_initial": remaining_initial,
        "in_retry_phase": in_retry_phase,
        "retry_pass_remaining": retry_pass_remaining,
        "completed_match_batches": list(batch_state.get("completed_match_batches", [])),
    }
    if pending_batch_match_raw is not None:
        next_batch_state["pending_batch_match"] = pending_batch_match_raw
    session.batch_state = next_batch_state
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
    explanation = interactive_feedback_explanation or question.explanation
    if not is_correct and question.question_type == "mcq" and question.correct_answer:
        ordered_opts = _get_ordered_mcq_options(
            question,
            session_id=session.id,
            shuffle_mode=batch_state.get("shuffle_mode", "original"),
        ) or []
        matched = next((opt for opt in ordered_opts if opt.get("key") == question.correct_answer), None)
        shown_key = matched.get("display_key") if matched else question.correct_answer
        correct_opt = matched.get("text") if matched else (question.answer_text or "")
        if not explanation:
            explanation = (
                f"Your selected option is incorrect. According to the source study material, "
                f"the correct answer is: {shown_key}). {correct_opt}"
            )

    return {
        "is_correct": is_correct,
        "attempt_number": attempt_number,
        "correct_answer": question.correct_answer,
        "answer_text": question.answer_text,
        "explanation": explanation,
        "interactive_feedback": interactive_feedback_detail,
        "added_to_retry_queue": not is_correct,
        "batch_completed": batch_completed_number,
        "batch_unlocked_next": batch_unlocked_next,
        "session_completed": session.session_status == "completed",
        "batch_summary": batch_summary,
        "round_summary": None,
        "session": serialize_session_state(db, session),
    }


def submit_learning_match_attempt(
    db: Session,
    user_id: str,
    session_id: str,
    batch_number: int,
    question_id: str,
    answer_key: str,
    expected_version: int | None = None,
) -> dict[str, Any]:
    """
    Validates a single selected (question_id, answer_key) tap pair:
    - If correct: strikes out both question and answer key in current round.
    - If incorrect: does NOT strike out either item, increments incorrect attempts, and flags question for retry.
    Once all questions in the round are struck out:
    - If any question had wrong attempts in this round, generates a new shuffled retry round with only missed questions.
    - If all questions were matched cleanly on first try, unlocks the next batch (or completes final batch).
    """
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

    batch_state = dict(session.batch_state or {})
    pending = dict(batch_state.get("pending_batch_match") or {})
    if not pending or int(pending.get("batch_number", 0)) != batch_number:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No pending matching activity found for this batch.",
        )

    q_ids = list(pending.get("question_ids") or [])
    options_meta = list(pending.get("options") or [])
    key_to_src = {opt["answer_key"]: opt["source_question_id"] for opt in options_meta}
    matched_qids = list(pending.get("matched_qids") or [])
    matched_pairs = dict(pending.get("matched_pairs") or {})
    wrong_qids = list(pending.get("wrong_qids") or [])

    if question_id not in q_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid question in matching pair.")
    if answer_key not in key_to_src:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid answer option in matching pair.")
    if question_id in matched_qids or answer_key in set(matched_pairs.values()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This question or answer is already matched and struck out.",
        )

    src_qid = key_to_src[answer_key]
    q_map = {
        q.id: q
        for q in db.scalars(select(Question).where(Question.id.in_(list({question_id, src_qid})))).all()
    }
    is_correct = src_qid == question_id
    if not is_correct:
        q_obj = q_map.get(question_id)
        src_obj = q_map.get(src_qid)
        if q_obj and src_obj and q_obj.answer_text and src_obj.answer_text:
            is_correct = _norm_answer_token(q_obj.answer_text) == _norm_answer_token(src_obj.answer_text)

    total_attempts = int(pending.get("total_match_attempts", 0)) + 1
    wrong_attempts_count = int(pending.get("wrong_attempts_count", pending.get("match_attempts", 0)))
    current_round = int(pending.get("round_number", 1))
    round_completed = False
    round_has_errors = False
    retry_round_started = False
    retry_question_count = 0
    batch_unlocked_next = False

    completed = list(session.completed_questions or [])
    retry_queue = list(session.retry_queue or [])
    first_correct = list(session.first_attempt_correct or [])
    required_retry = list(session.required_retry_questions or [])

    if session.mode == "match_following":
        prev_q_attempts = db.scalars(
            select(LearningAttempt.id).where(
                LearningAttempt.session_id == session.id,
                LearningAttempt.question_id == question_id,
            )
        ).all()
        attempt_number = len(prev_q_attempts) + 1
        src_q_obj = q_map.get(src_qid)
        db.add(
            LearningAttempt(
                user_id=user_id,
                session_id=session.id,
                question_id=question_id,
                selected_answer=json.dumps(
                    {
                        "mode": "match_following",
                        "batch": batch_number,
                        "round": current_round,
                        "answer_key": answer_key,
                        "matched_answer_text": src_q_obj.answer_text if src_q_obj else None,
                    },
                    ensure_ascii=False,
                ),
                is_correct=is_correct,
                attempt_number=attempt_number,
            )
        )
        session.total_attempts = (session.total_attempts or 0) + 1

    if not is_correct:
        wrong_attempts_count += 1
        if question_id not in wrong_qids:
            wrong_qids.append(question_id)
        if session.mode == "match_following":
            if question_id not in required_retry:
                required_retry.append(question_id)
            if question_id not in retry_queue:
                retry_queue.append(question_id)
            session.required_retry_questions = required_retry
            session.retry_queue = retry_queue
        pending["wrong_qids"] = wrong_qids
        pending["wrong_attempts_count"] = wrong_attempts_count
        pending["total_match_attempts"] = total_attempts
        pending["match_attempts"] = wrong_attempts_count
        batch_state["pending_batch_match"] = pending
        session.batch_state = batch_state
        session.version = (session.version or 1) + 1
        session.updated_at = utcnow()
        db.commit()
        db.refresh(session)
    else:
        matched_qids.append(question_id)
        matched_pairs[question_id] = answer_key
        pending["matched_qids"] = matched_qids
        pending["matched_pairs"] = matched_pairs
        pending["wrong_attempts_count"] = wrong_attempts_count
        pending["total_match_attempts"] = total_attempts

        if session.mode == "match_following":
            if question_id not in wrong_qids:
                if question_id not in completed:
                    completed.append(question_id)
                retry_queue = [qid for qid in retry_queue if qid != question_id]
                if attempt_number == 1 and question_id not in required_retry and question_id not in first_correct:
                    first_correct.append(question_id)
            session.completed_questions = completed
            session.retry_queue = retry_queue
            session.first_attempt_correct = first_correct

        all_done_in_round = len(matched_qids) >= len(q_ids)
        if not all_done_in_round:
            batch_state["pending_batch_match"] = pending
            session.batch_state = batch_state
            session.version = (session.version or 1) + 1
            session.updated_at = utcnow()
            db.commit()
            db.refresh(session)
        else:
            round_completed = True
            q_order = list(session.question_order or [])
            decoy_pool = list(batch_state.get("decoy_pool_ids") or [])
            full_batch_ids = decoy_pool if decoy_pool else _get_batch_ids(q_order, batch_number)
            if wrong_qids:
                # Mistakes happened during this round -> repeat ONLY the missed question(s) in a fresh shuffled round
                round_has_errors = True
                retry_round_started = True
                retry_question_count = len(wrong_qids)
                next_pending = _create_pending_batch_match(
                    batch_number=batch_number,
                    round_q_ids=wrong_qids,
                    batch_ids=full_batch_ids,
                    round_number=current_round + 1,
                )
                next_pending["wrong_attempts_count"] = wrong_attempts_count
                next_pending["total_match_attempts"] = total_attempts
                batch_state["pending_batch_match"] = next_pending
                session.batch_state = batch_state
                session.version = (session.version or 1) + 1
                session.updated_at = utcnow()
                db.commit()
                db.refresh(session)
            else:
                # Completed current round with ZERO wrong attempts -> unlock next batch (or finish session)
                completed_matches = list(batch_state.get("completed_match_batches", []))
                if batch_number not in completed_matches:
                    completed_matches.append(batch_number)
                next_batch = batch_number + 1
                next_batch_ids = _get_batch_ids(q_order, next_batch)

                next_question_id: str | None = None
                remaining_initial: list[str] = []
                next_batch_pending: dict[str, Any] | None = None
                if next_batch_ids:
                    session.current_batch = next_batch
                    batch_unlocked_next = True
                    if session.mode == "match_following":
                        next_batch_pending = _create_pending_batch_match(
                            next_batch,
                            next_batch_ids,
                            batch_ids=decoy_pool or (q_order if len(next_batch_ids) == 1 else next_batch_ids),
                        )
                    else:
                        next_question_id = next_batch_ids[0]
                        remaining_initial = next_batch_ids[1:]
                else:
                    session.session_status = "completed"

                if session.mode == "match_following":
                    session.retry_queue = []

                session.current_question_id = next_question_id
                next_batch_state: dict[str, Any] = {
                    "flow": batch_state.get("flow", "batch_5"),
                    "shuffle_mode": batch_state.get("shuffle_mode", "original"),
                    "remaining_initial": remaining_initial,
                    "in_retry_phase": False,
                    "retry_pass_remaining": [],
                    "completed_match_batches": completed_matches,
                }
                if decoy_pool:
                    next_batch_state["decoy_pool_ids"] = decoy_pool
                if next_batch_pending is not None:
                    next_batch_state["pending_batch_match"] = next_batch_pending
                session.batch_state = next_batch_state
                session.version = (session.version or 1) + 1
                session.updated_at = utcnow()
                db.commit()
                db.refresh(session)

    return {
        "is_correct": is_correct,
        "question_id": question_id,
        "answer_key": answer_key,
        "completed_round_number": current_round,
        "wrong_attempts_count": wrong_attempts_count,
        "total_match_attempts": total_attempts,
        "round_completed": round_completed,
        "round_has_errors": round_has_errors,
        "retry_round_started": retry_round_started,
        "retry_question_count": retry_question_count,
        "batch_unlocked_next": batch_unlocked_next,
        "session_completed": session.session_status == "completed",
        "session": serialize_session_state(db, session),
    }


def submit_learning_batch_match(
    db: Session,
    user_id: str,
    session_id: str,
    batch_number: int,
    pairs: list[LearningMatchPair],
    expected_version: int | None = None,
) -> dict[str, Any]:
    """
    Validates the batch-based Match the Correct Answer activity.
    Unlocks the next batch (or completes the session on the final batch) only when
    every question in the current batch is paired with its correct answer.
    """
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

    batch_state = dict(session.batch_state or {})
    pending = dict(batch_state.get("pending_batch_match") or {})
    if not pending or int(pending.get("batch_number", 0)) != batch_number:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No pending matching activity found for this batch.",
        )

    q_ids = list(pending.get("question_ids") or [])
    options_meta = list(pending.get("options") or [])
    key_to_src = {opt["answer_key"]: opt["source_question_id"] for opt in options_meta}

    if len(pairs) != len(q_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please match every question with an answer before validating.",
        )

    submitted_by_qid: dict[str, str] = {}
    used_keys: set[str] = set()
    for p in pairs:
        if p.question_id not in q_ids:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid question in matching pairs.")
        if p.answer_key not in key_to_src:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid answer option in matching pairs.")
        if p.question_id in submitted_by_qid or p.answer_key in used_keys:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Each question must be matched with a unique answer.",
            )
        submitted_by_qid[p.question_id] = p.answer_key
        used_keys.add(p.answer_key)

    q_map = {
        q.id: q
        for q in db.scalars(select(Question).where(Question.id.in_(q_ids))).all()
    }

    pair_results: list[dict[str, Any]] = []
    correct_count = 0
    for qid in q_ids:
        sel_key = submitted_by_qid[qid]
        src_qid = key_to_src[sel_key]
        is_match_ok = src_qid == qid
        if not is_match_ok:
            q_obj = q_map.get(qid)
            src_obj = q_map.get(src_qid)
            if q_obj and src_obj and q_obj.answer_text and src_obj.answer_text:
                is_match_ok = _norm_answer_token(q_obj.answer_text) == _norm_answer_token(src_obj.answer_text)
        if is_match_ok:
            correct_count += 1
        pair_results.append({
            "question_id": qid,
            "answer_key": sel_key,
            "is_correct": is_match_ok,
        })

    match_attempts = int(pending.get("match_attempts", 0)) + 1
    all_correct = correct_count == len(q_ids)

    batch_unlocked_next = False
    if not all_correct:
        pending["match_attempts"] = match_attempts
        batch_state["pending_batch_match"] = pending
        session.batch_state = batch_state
        session.version = (session.version or 1) + 1
        session.updated_at = utcnow()
        db.commit()
        db.refresh(session)
    else:
        completed_matches = list(batch_state.get("completed_match_batches", []))
        if batch_number not in completed_matches:
            completed_matches.append(batch_number)
        q_order = list(session.question_order or [])
        next_batch = batch_number + 1
        next_batch_ids = _get_batch_ids(q_order, next_batch)

        next_question_id: str | None = None
        remaining_initial: list[str] = []
        if next_batch_ids:
            session.current_batch = next_batch
            next_question_id = next_batch_ids[0]
            remaining_initial = next_batch_ids[1:]
            batch_unlocked_next = True
        else:
            session.session_status = "completed"

        session.current_question_id = next_question_id
        session.batch_state = {
            "flow": batch_state.get("flow", "batch_5"),
            "shuffle_mode": batch_state.get("shuffle_mode", "original"),
            "remaining_initial": remaining_initial,
            "in_retry_phase": False,
            "retry_pass_remaining": [],
            "completed_match_batches": completed_matches,
        }
        session.version = (session.version or 1) + 1
        session.updated_at = utcnow()
        db.commit()
        db.refresh(session)

    return {
        "all_correct": all_correct,
        "batch_number": batch_number,
        "correct_count": correct_count,
        "total_pairs": len(q_ids),
        "match_attempts": match_attempts,
        "pair_results": pair_results,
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
                select(Question.id).where(
                    Question.chapter_id == ch.id,
                    Question.is_published.is_(True),
                    Question.is_verified.is_(True),
                    or_(
                        Question.question_type != "mcq",
                        Question.correct_answer.is_not(None),
                    ),
                )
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
        "chapter_id": session.chapter_id,
        "chapter_ids": list(session.chapter_ids or []),
        "question_types": list(session.question_types or []),
        "mode": session.mode,
        "shuffle_mode": (session.batch_state or {}).get("shuffle_mode", "original"),
    }


def retry_incorrect_from_session(db: Session, user_id: str, session_id: str) -> dict[str, Any]:
    """Start a fresh practice session with ONLY the missed questions from a completed session."""
    src = db.get(LearningSession, session_id)
    if not src or src.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")

    missed_qids = list(dict.fromkeys(src.required_retry_questions or []))
    if not missed_qids:
        # Fallback for legacy sessions: derive any questions answered wrong at least once
        wrong_attempts = list(
            db.scalars(
                select(LearningAttempt.question_id).where(
                    LearningAttempt.session_id == src.id,
                    LearningAttempt.user_id == user_id,
                    LearningAttempt.is_correct.is_(False),
                )
            ).all()
        )
        wrong_set = set(wrong_attempts)
        order_index = {qid: idx for idx, qid in enumerate(src.question_order or [])}
        missed_qids = sorted(wrong_set, key=lambda qid: order_index.get(qid, 999999))

    if not missed_qids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="There are no incorrect questions to retry in this session.",
        )

    src_chapters = list(src.chapter_ids or ([src.chapter_id] if src.chapter_id else []))
    normalized_mode = "interactive_2m" if src.mode == "interactive" else src.mode
    target_mode = (
        normalized_mode
        if normalized_mode in ("standard", "interactive_2m", "match_following")
        else "standard"
    )
    missed_types = list(
        dict.fromkeys(
            db.scalars(
                select(Question.question_type).where(Question.id.in_(missed_qids))
            ).all()
        )
    )
    raw_src_types = list(src.question_types or [])
    if target_mode in ("interactive_2m", "match_following"):
        # Derive actual 2M/3M types from missed questions if src.question_types was missing/broad
        derived_interactive = [qt for qt in missed_types if qt in ("very_short", "short")]
        filtered_src = [qt for qt in raw_src_types if qt in ("very_short", "short")]
        src_types = list(dict.fromkeys(filtered_src + derived_interactive)) or ["very_short"]
    else:
        src_types = raw_src_types or missed_types or ["mcq", "very_short", "short", "long"]
    src_shuffle = (src.batch_state or {}).get("shuffle_mode", "original")

    decoy_pool: list[str] | None = None
    if target_mode == "match_following":
        pool = list(dict.fromkeys(src.question_order or []))
        if len(pool) <= 1:
            extra = list(
                db.scalars(
                    select(Question.id)
                    .where(
                        Question.question_type.in_(src_types),
                        Question.is_published.is_(True),
                        Question.is_verified.is_(True),
                    )
                    .limit(4)
                ).all()
            )
            pool = list(dict.fromkeys(pool + extra))
        decoy_pool = pool

    return start_learning_session(
        db=db,
        user_id=user_id,
        chapter_id=src.chapter_id,
        chapter_ids=src_chapters,
        question_types=src_types,
        mode=target_mode,
        shuffle_mode=src_shuffle,
        restart=True,
        only_question_ids=missed_qids,
        match_decoy_pool_ids=decoy_pool,
    )


def delete_learning_session(db: Session, user_id: str, session_id: str) -> dict[str, Any]:
    """Permanently delete a user's unfinished learning session and its saved attempts."""
    session = db.get(LearningSession, session_id)
    if not session or session.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning session not found.")
    if session.session_status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only unfinished learning sessions can be deleted.",
        )

    db.execute(
        delete(LearningAttempt).where(
            LearningAttempt.session_id == session.id,
            LearningAttempt.user_id == user_id,
        )
    )
    db.delete(session)
    db.commit()
    return {"deleted": True, "session_id": session_id}


def clear_unfinished_learning_sessions(db: Session, user_id: str) -> dict[str, Any]:
    """Permanently delete all unfinished learning sessions and their attempts for a user."""
    deleted_ids = list(
        db.scalars(
            select(LearningSession.id).where(
                LearningSession.user_id == user_id,
                LearningSession.session_status == "in_progress",
            )
        ).all()
    )
    if deleted_ids:
        db.execute(
            delete(LearningAttempt).where(
                LearningAttempt.session_id.in_(deleted_ids),
                LearningAttempt.user_id == user_id,
            )
        )
        db.execute(
            delete(LearningSession).where(
                LearningSession.id.in_(deleted_ids),
                LearningSession.user_id == user_id,
            )
        )
        db.commit()
    return {"deleted_count": len(deleted_ids), "deleted_session_ids": deleted_ids}
