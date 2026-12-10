# CAMPUSNEXUS Testing & Verification Guide

## Backend Test Suite (`backend/tests/`)
Run with:
```bash
cd /home/z/Desktop/CampusNexus/backend
.venv/bin/pytest -v
```
- `test_campusnexus.py` (7 tests): Synthetic dataset counts, independent hard-constraint validation, OR-Tools generation + `CSE Lab 01` rescheduling + rollback, infeasible active-timetable preservation, CRUD/analytics/copilot/PDF+CSV reports, 15-step live demo workflow, and Digital Twin occupancy & disruption verification.
- `test_imports_rbac_resilience.py` (3 tests): `.xlsx` template export, unauthenticated Real Workspace `401` denial, Demo-to-Real `403` cross-workspace denial, atomic rollback on bad Excel rows + downloadable `errors.csv`, multi-sheet dry-run/commit/idempotent re-import -> Real Workspace CP-SAT solve respecting `blocked_periods`, `409 Conflict` CRUD dependency guards, Excel `.xlsx` reports, 6-role RBAC + HOD department scoping, targeted post-activation notifications, and Resilience Score calculation.
- `test_jobs_celery.py` (2 tests): Async timetable generation (`HTTP 202` → `COMPLETED` + validation), idempotency key deduplication, non-destructive What-If simulation, failed/infeasible async task preserving active timetable, async PDF report export & download, atomic CSV bulk import + invalid rollback, concurrent optimization `409` lock, `QUEUED` job cancellation, and Redis broker unavailable (`503` + `FAILED` SQLite record).
- `test_workspaces_and_3d_provenance.py` (2 tests): Demo vs. Real Institution workspace isolation (`X-Workspace`), Demo-only reset safety leaving Real records untouched, 3D building/room provenance summaries, and Campus Editor geometry update endpoints.

Latest full backend run: **14 passed in 172.98s**.

## Live Redis + Celery Worker Verification
Start Redis (`docker compose up -d redis`) and worker (`.venv/bin/celery -A app.celery_app worker --loglevel=info --concurrency=2`), then verify:
- `/api/jobs/health` returns `healthy`, `redis_reachable: true`, `workers_online >= 1`
- Real queued jobs (`timetable/generate`, `reports`) transition `QUEUED -> RUNNING -> VALIDATING -> COMPLETED`
- Worker restart recovery: jobs queued while worker is stopped (`status: degraded`) are persisted in Redis/SQLite and executed cleanly once the worker restarts.

## Frontend Test Suite (`frontend/src/test/App.test.tsx`)
Run with:
```bash
cd /home/z/Desktop/CampusNexus/frontend
npm run test
npm run build
```
Verifies `/` + all 15 console routes (`/dashboard`, `/timetable`, `/scheduler`, `/rescheduling`, `/digital-twin`, `/resources`, `/faculty`, `/batches`, `/courses`, `/imports`, `/copilot`, `/analytics`, `/jobs`, `/reports`, `/settings`) render cleanly, dashboard KPIs render accurately, isolated landing preview toggles safely, 2D Digital Twin fallback opens `RoomDetailDrawer` + `CampusEditorModal`, `Ctrl+K` Command Palette + workspace switcher operate cleanly, Resilience Score Studio + `AuthModal` render properly, TypeScript compiles (`tsc -b`), and Vite production build succeeds (**21 passed in 5.80s**).
