# CAMPUSNEXUS — Performance Architecture & Measured Metrics

## Frontend Bundle & Route Chunking
Observed from production `tsc -b && vite build` (`9.02s`):
- Initial CSS bundle: `45.95 kB` (`8.33 kB` gzip)
- Main bundle (`index`): `841.82 kB` (`246.82 kB` gzip)
- Lazy route chunks: `ReportsPage` (`6.43 kB`), `AnalyticsPage` (`7.69 kB`), `JobsMonitorPage` (`10.86 kB`), `ImportWizardPage` (`14.10 kB`), `TimetablePage` (`16.38 kB`), `EmergencyReschedulingPage` (`19.80 kB`), `SchedulerPage` (`19.89 kB`), `DigitalTwinPage` (`49.76 kB`)
- Lazy 3D engine (`CampusScene3D`): `929.32 kB` (`251.66 kB` gzip) — loaded only when `/digital-twin` initializes WebGL.

## Database Indexes & Solver Concurrency
- Composite SQLite indexes applied safely via `backend/app/migrations.py`:
  `ix_alloc_ver_room_slot`, `ix_alloc_ver_day_period`, `ix_sessions_ws_course`, `ix_disruptions_ws_status`, `ix_notifications_ws_read`.
- Celery worker runs with bounded concurrency (`--concurrency=2`) so OR-Tools solves never saturate CPU or starve FastAPI requests.

## Measured Runtime Latencies (Firefox Headless Marionette -> Live Stack)
- `/dashboard` hydrated telemetry (`134 / 134`): `483 ms`
- `/digital-twin` hydrated telemetry + Three.js WebGL scene: `2726 ms`
- Full Backend Test Suite (`14` tests across OR-Tools, imports, RBAC, workspaces, and Celery): `172.98 s`
- Frontend Vitest Suite (`21` tests across all 16 routes & interactions): `5.80 s`
