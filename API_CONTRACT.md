# CAMPUSNEXUS REST API Contract

Interactive OpenAPI documentation is available at `http://localhost:8000/docs`.

## Background Jobs (Redis + Celery)
- `GET /api/jobs/health` — Live Redis broker ping & Celery worker count (`healthy` | `degraded` | `unavailable`)
- `GET /api/jobs` — Persistent SQLite background job history
- `GET /api/jobs/{job_uuid}` — Poll real job state, stage, timestamps, results, and errors
- `POST /api/jobs/timetable/generate` — Returns `HTTP 202` (`409` if concurrent solver active, `503` if Redis unavailable)
- `POST /api/jobs/timetable/reschedule` — Returns `HTTP 202` for minimum-disruption emergency rescheduling
- `POST /api/jobs/simulate` — Returns `HTTP 202` for non-destructive What-If simulation
- `POST /api/jobs/reports` — Returns `HTTP 202` for background PDF/CSV generation
- `POST /api/jobs/import` — Returns `HTTP 202` for atomic CSV bulk import (`rooms` | `faculty`)
- `POST /api/jobs/{job_uuid}/cancel` — Safely cancels a `QUEUED` job
- `GET /api/jobs/{job_uuid}/download` — Downloads generated report file safely

## Campus Digital Twin
- `GET /api/digital-twin` — Returns buildings, floors, real-time room statuses (`available` | `occupied` | `upcoming` | `unavailable`), `current_allocation`, `next_session`, `next_available_slot`, weekly slot matrices, and occupancy heatmaps for selected `version_id`, `day`, `period`, `building`, `floor`, `department`, `room_type`, and `status`.

## Scheduler, Campus CRUD, Intelligence & Reports
- Synchronous scheduler & versioning: `/api/scheduler/generate`, `/api/scheduler/current`, `/api/scheduler/versions`, `/api/scheduler/validate`, `/api/scheduler/reschedule`, `/api/scheduler/approve`, `/api/scheduler/rollback`, `/api/scheduler/demo-scenario`
- Campus CRUD: `/api/faculty`, `/api/rooms`, `/api/batches`, `/api/courses`, `/api/availability`, `/api/resources`, `/api/search`
- Disruptions: `/api/disruptions`
- Analytics, Copilot, Reports & Settings: `/api/dashboard`, `/api/analytics/utilization`, `/api/analytics/workload`, `/api/copilot/status`, `/api/copilot/chat`, `/api/reports/summary`, `/api/reports/export`, `/api/audit-logs`, `/api/settings`
