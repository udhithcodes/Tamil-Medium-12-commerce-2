---
trigger: always_on
description: Strictly preserve all existing platform features and restrict edits solely to what the user explicitly requests.
---

# Preserve Existing Features & Strict Change Scope

1. **Change Only What Is Requested**
   - Only modify the exact files, UI components, API endpoints, or logic that the user explicitly asks to change.
   - Never refactor, restyle, rename, or remove unrelated existing code, pages, or UI elements while working on a request.

2. **Never Break or Alter Existing Working Features**
   Unless the user explicitly instructs otherwise, keep all existing features intact across `frontend/`, `backend/`, and `supabase/`:
   - **Learning Exam — 1-Mark MCQs:** Preserve the **5-Question Batch Retry System** (questions grouped in batches of 5; wrong answers go into the retry queue and repeat until every question in the current batch is answered correctly before unlocking the next batch).
   - **Learning Exam — 2-Mark & 3-Mark Oral Checklist:** Preserve the point-by-point / line-by-line Yes/No tick checklist flow and batch review.
   - **Learning Exam — Interactive 2-Marks & Interactive 3-Marks:** Preserve the click-to-select / click-to-place blank-filling mode, toggleable **Show Hint** button (hidden until clicked), mistake breakdown when wrong, and answer display on correct submission.
   - **Learning Exam — 5-Mark Long Answers & Setup:** Preserve 5-mark practice, unfinished session **Delete / Clear All** controls, section dividers, chapter/category filters, and **Question & Answer Option Order** (`Original Order (Default)`, `Mix Questions`, `Mix Answer Options`, `Mix Both`).
   - **Real Exam Mode:** Preserve backend randomization, strict hiding of answer keys/explanations during active exams, server-timestamp countdown timer, navigation palette, confirmation dialog, and permanent Supabase scoring/results.
   - **Persistence & Resume:** Preserve immediate autosave, offline backup sync, and exact resume from unfinished sessions.
   - **Theme, Auth, Data & Admin:** Preserve the Cream (`#F3EEE3`) / Ink Black (`#111111`) / Burnt Orange (`#D9541E`) color palette, Google OAuth + Supabase RLS isolation, original Tamil PDF content, and Admin review/publish tools.

3. **Clarify Conflicts Instead of Changing Existing Behavior**
   - If a new request seems to conflict with an existing feature or leaves ambiguity about whether an existing mode should change, ask the user before modifying existing behavior.

4. **Verify No Regressions**
   - After making requested changes, run tests/checks covering both the changed area and existing modes to verify nothing was unintentionally altered.
