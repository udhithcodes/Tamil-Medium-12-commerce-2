FROM python:3.12-slim

WORKDIR /app

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY supabase/seed/questions_master.json ./supabase/seed/questions_master.json
COPY supabase/seed/extraction_completeness_report.json ./supabase/seed/extraction_completeness_report.json

ENV SEED_MASTER_JSON=/app/supabase/seed/questions_master.json
ENV EXTRACTION_REPORT_JSON=/app/supabase/seed/extraction_completeness_report.json
ENV PORT=8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
