# Tamil Nadu 12th Commerce Exam & Learning Platform (Tamil Medium 2026–2027)

Complete full-stack online examination and learning platform built for Class 12 Tamil Nadu State Board Commerce students (Tamil Medium), powered by the **complete 73-page PDF study material** (`12th Commerce New Study Materials TM 2026–2027`, Mr. P. Vaheeswaran).

## Key Features

- **Authoritative PDF Question Bank (All 73 Pages, All 28 Chapters, 403 Questions)**:
  - **140** MCQs (சரியான விடையை தேர்ந்தெடு) — 1 mark each
  - **111** Very Short Questions (குறு வினாக்கள்) — 2 marks each
  - **84** Short Answer Questions (சிறு வினாக்கள்) — 3 marks each
  - **68** Long Answer Questions (பெரு வினாக்கள்) — 5 marks each
  - Rendered with **Noto Sans Tamil** font, preserving Tamil terminology, comparison tables, subheadings, and diagram hierarchies.
  - Because the PDF OCR stream uses legacy Bamini font encoding, every page image (pages 1–73) was visually transcribed directly into exact Tamil Unicode.
  - See [EXTRACTION_REPORT.md](supabase/seed/EXTRACTION_REPORT.md) for the full chapter-by-chapter completeness report and flagged items for admin review.
- **Learning Exam with Exact 5-Question Retry System**:
  - Questions are divided into batches of 5.
  - Wrong answers enter the retry queue and **strictly lock the next batch** until every original question in the current batch is answered correctly at least once.
  - Instant green/red feedback with original textbook answers (and structured reveal/self-assessment for descriptive questions).
  - Full progress persistence and resume from the exact question, batch, and retry queue.
- **Realistic Real Exam Simulator**:
  - Balanced backend randomization across chapters with zero duplicates.
  - Supports **100-question**, **150-question (mixed)**, **Full Syllabus**, and **Chapter-wise** exams.
  - Refuses to invent fake questions when fewer eligible MCQs exist (clearly reports 138 verified MCQs vs 401 mixed verified questions).
  - **Strict answer-key secrecy** during active examinations.
  - **Server-side countdown timer** anchored to `end_time` (closing the browser does not pause the clock; expired exams auto-finalize).
  - Immediate auto-save + periodic sync + localStorage offline backup queue + duplicate submission prevention.
  - Descriptive answers are queued for manual review rather than auto-marked wrong.
- **Security & RBAC**:
  - Supabase Google OAuth + JWT validation on FastAPI.
  - Strict Supabase PostgreSQL Row Level Security (RLS) isolating every student's sessions, attempts, exams, and results.
  - Backend-enforced Administrator RBAC for question verification, publishing, CRUD, PDF extraction review, and student monitoring.

## Project Structure

```
├── frontend/                  # React + TypeScript + Tailwind CSS (Vite)
│   ├── src/
│   │   ├── components/        # AppLayout, ProtectedRoute, RichAnswerText
│   │   ├── contexts/          # AuthContext (Supabase Google OAuth)
│   │   ├── pages/             # All 15 student & admin pages
│   │   ├── services/          # Supabase client & FastAPI API client
│   │   ├── types/             # TypeScript interfaces
│   │   └── utils/             # Offline backup store & formatters
│   └── vercel.json
├── backend/                   # Python FastAPI REST API
│   ├── app/
│   │   ├── api/               # profile, chapters, learning, exams, admin
│   │   ├── core/              # config, JWT auth, rate limiter
│   │   ├── database/          # SQLAlchemy session & auto-seeder
│   │   ├── models/            # Portable PostgreSQL/SQLite ORM models
│   │   ├── schemas/           # Pydantic v2 DTOs
│   │   ├── services/          # 5-question retry engine & Real Exam engine
│   │   └── main.py
│   ├── tests/                 # Comprehensive pytest suite
│   ├── build_seed.py          # Validator & SQL seed generator
│   ├── Dockerfile
│   └── render.yaml
├── supabase/
│   ├── migrations/001_initial_schema.sql
│   └── seed/
│       ├── chapters/          # Verified Tamil Unicode JSON (Ch 1–28)
│       ├── questions_master.json
│       ├── 001_questions_seed.sql
│       ├── extraction_completeness_report.json
│       └── EXTRACTION_REPORT.md
└── .env.example
```

## 1. Supabase Setup

1. Create a new project in [Supabase](https://supabase.com).
2. In **SQL Editor**, run:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/seed/001_questions_seed.sql`
3. In **Authentication → Providers → Google**:
   - Enable Google OAuth and add your Google Cloud OAuth Client ID and Secret.
   - Add redirect URLs: `http://localhost:5173/dashboard` and `https://YOUR_VERCEL_DOMAIN/dashboard`.
4. Copy your project credentials from **Settings → API** and **Settings → Database**:
   - `DATABASE_URL` (backend only)
   - `SUPABASE_JWT_SECRET` (backend only)
   - `SUPABASE_URL` & `SUPABASE_ANON_KEY` (frontend + backend)
5. Promote your admin account either by setting `ADMIN_EMAILS=you@gmail.com` in the backend env, or via SQL:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'you@gmail.com';
   ```

## 2. Backend Setup (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env   # Fill in Supabase credentials
uvicorn app.main:app --reload --port 8000
```

Run automated backend test suite:
```bash
pytest -v backend/tests/test_platform.py
```

## 3. Frontend Setup (React + Vite + Tailwind)

```bash
cd frontend
npm install
# Create frontend/.env with:
# VITE_SUPABASE_URL=...
# VITE_SUPABASE_ANON_KEY=...
# VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev
```

Build for production:
```bash
npm run build
```

## 4. Deployment

- **Frontend (Vercel)**: Import repo, set Root Directory to `frontend`, add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`, deploy (`vercel.json` handles SPA rewrites).
- **Backend (Render / Railway / Fly.io)**: Deploy using `backend/render.yaml` or `backend/Dockerfile` with `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`, `ADMIN_EMAILS`, `ALLOWED_ORIGINS`, and `ALLOW_DEV_AUTH=false`.
- **Database**: Hosted on Supabase PostgreSQL with RLS enabled on every private table.
