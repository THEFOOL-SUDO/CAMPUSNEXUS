# CAMPUSNEXUS — The Intelligent Campus Operating System

**Problem Statement:** PS06 — Intelligent Campus Resource Allocation and Dynamic Scheduling System (RMKCET 24-Hour Internal Hackathon)

CAMPUSNEXUS is an AI-powered campus operating platform that optimizes classrooms, laboratories, faculty, student batches, and academic schedules using **Google OR-Tools CP-SAT**, **independent hard-constraint validation**, **minimum-disruption emergency rescheduling**, a **procedural 3D Campus Digital Twin (Three.js + R3F with 2D SVG fallback)**, **Demo vs. Real workspace isolation**, **Redis + Celery asynchronous background task execution**, **Resource Intelligence analytics**, and a **server-side Gemini Copilot (with verified deterministic fallback)**.

> **Dataset Notice:** All pre-loaded campus records (24 classrooms, 6 laboratories, 42 faculty, 12 batches, 20 courses, 3 buildings) are **synthetic demo data**, not official RMKCET institutional data.

---

## Quick Start (Full Stack: Redis + Celery + FastAPI + React)

### 1. Start Redis Message Broker (Docker Compose)
```bash
cd /home/z/Desktop/CampusNexus
docker compose up -d redis
```
- Runs `redis:7-alpine` (`campusnexus-redis`) on `127.0.0.1:6390` (configurable via `CAMPUSNEXUS_REDIS_PORT` in `.env`).
- SQLite (`backend/campusnexus.db`) remains the persistent source of truth.

### 2. Backend Setup & Run FastAPI
```bash
cd /home/z/Desktop/CampusNexus/backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
- FastAPI interactive docs: `http://localhost:8000/docs`
- SQLite schema migrations and synthetic campus seeding run automatically on startup.

### 3. Start Celery Worker + Beat Scheduler (Separate Process)
```bash
cd /home/z/Desktop/CampusNexus/backend
.venv/bin/celery -A app.celery_app worker -B --loglevel=info --concurrency=2
```
- Executes OR-Tools timetable generation, emergency rescheduling, what-if simulations, large PDF/CSV report exports, atomic bulk CSV imports, and the **Daily 06:00 AM `Asia/Kolkata` Schedule Sync** (`campusnexus.daily_0600_sync`).

### 4. Frontend Setup & Run
```bash
cd /home/z/Desktop/CampusNexus/frontend
npm install
npm run dev
```
- Web application: `http://localhost:5173` (proxies `/api/*` to `http://localhost:8000`).

### 5. Production Build & Automated Tests
```bash
# Backend pytest suite (27 tests across RBAC, Cohort Calendars, Syllabus & Substitutes, Multimodal Imports, Reports Privacy, Daily Sync, Guided Demo, Solver, and Celery jobs)
cd /home/z/Desktop/CampusNexus/backend && .venv/bin/pytest -v

# Frontend Vitest suite (33 tests across all 23 routes, Student pruned nav, Studio @dnd-kit, Calendar Excel modal, Digital Twin fallback, Ctrl+K, ThemeToggle) & Vite production build
cd /home/z/Desktop/CampusNexus/frontend && npm run test && npm run build
```

---

## Documentation Index
- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md)
- [API_CONTRACT.md](./API_CONTRACT.md)
- [TESTING.md](./TESTING.md)
- [DEMO_GUIDE.md](./DEMO_GUIDE.md)
- [PROJECT_STATUS.md](./PROJECT_STATUS.md)
- [DIGITAL_TWIN_GUIDE.md](./DIGITAL_TWIN_GUIDE.md)
- [DATA_IMPORT_GUIDE.md](./DATA_IMPORT_GUIDE.md)
- [OPTIMIZATION_GUIDE.md](./OPTIMIZATION_GUIDE.md)
- [PERFORMANCE.md](./PERFORMANCE.md)
- [SECURITY.md](./SECURITY.md)
