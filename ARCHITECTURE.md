# CAMPUSNEXUS Architecture

## System Overview
CAMPUSNEXUS uses a modular, persistent-first architecture where **SQLite** is the single source of truth and **Redis + Celery** execute CPU-intensive OR-Tools optimizations and exports asynchronously:

1. **Frontend (`frontend/`)** — React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts.
   - Unified enterprise-light design (`#F5F7F6` canvas, `#102D26` emerald-slate sidebar, `#167A55` primary accent).
   - 14 routed modules inside `AppShell`: `/dashboard`, `/timetable`, `/scheduler`, `/rescheduling`, `/digital-twin`, `/resources`, `/faculty`, `/batches`, `/courses`, `/copilot`, `/analytics`, `/jobs`, `/reports`, `/settings`.
   - Interactive 2D SVG Campus Digital Twin (`DigitalTwinPage.tsx`) rendering Campus Site Overview + Architectural Floor Plans (`Available`, `Occupied`, `Upcoming`, `Maintenance / Offline`, and `Utilization Heatmap` overlay).
2. **Backend API (`backend/app/`)** — FastAPI + Pydantic v2 + SQLAlchemy 2.x + SQLite (WAL + FK enforcement) + migration-safe schema upgrades (`migrations.py`).
   - Routers: `campus.py`, `scheduler.py`, `intelligence.py`, `jobs.py`.
   - Services: `timetable_service.py`, `digital_twin_service.py`, `analytics_service.py`, `copilot_service.py`, `report_service.py`, `session_sync.py`.
3. **Optimization & Independent Validation (`backend/app/solver/`)**
   - `scheduler.py`: Google OR-Tools CP-SAT engine enforcing 9 hard constraints and configurable soft objective weights (including minimum-disruption emergency rescheduling).
   - `validator.py`: Independent pure-Python post-solve verifier audited before any version activation.
4. **Redis + Celery Asynchronous Task Layer (`celery_app.py`, `tasks.py`, `docker-compose.yml`)**
   - `redis:7-alpine` acts strictly as a transient message broker (`CELERY_BROKER_URL`).
   - FastAPI validates input, creates a persistent `BackgroundJob` row in SQLite (`QUEUED`), enforces concurrent solver locking & idempotency keys, enqueues the Celery task, and returns `HTTP 202`.
   - Celery workers transition states truthfully (`QUEUED` → `RUNNING` → `VALIDATING` → `COMPLETED` / `FAILED` / `CANCELLED`) in SQLite and never overwrite active timetables on `INFEASIBLE` / `UNKNOWN` / validation failure.
5. **AI Copilot Adapter (`copilot_service.py`)**
   - Server-side `google-genai` adapter when `GEMINI_API_KEY` is configured, with a verified deterministic SQLite-grounded intent engine fallback.
