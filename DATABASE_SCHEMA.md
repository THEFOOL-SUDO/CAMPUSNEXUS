# CAMPUSNEXUS Database Schema

Engine: SQLite (`PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL`) managed via SQLAlchemy ORM (`backend/app/models.py`) and migration-safe startup upgrades (`backend/app/migrations.py`).

## Tables

- **`buildings`**: `id`, `code` (unique), `name` (unique), `short_name`, `description`, `wing_layout`, `site_x`, `site_y`, `is_synthetic`
- **`floors`**: `id`, `building_id` (FK -> `buildings.id`), `floor_number`, `label`, `corridor_label`, `svg_width`, `svg_height`, `is_synthetic`
- **`rooms`**: `id`, `room_code` (unique), `name`, `building`, `floor`, `building_id` (FK), `floor_id` (FK), `capacity`, `room_type`, `is_available`, `unavailable_reason`, `x_pos`, `y_pos`, `supported_subjects_json`, `is_synthetic`
- **`faculty`**, **`equipment`**, **`room_equipment`**, **`batches`**, **`courses`**, **`faculty_courses`**, **`availabilities`**, **`sessions`**: Core academic & scheduling entities.
- **`timetable_versions`** & **`allocations`**: Versioned schedules with solver status (`OPTIMAL` | `FEASIBLE` | `INFEASIBLE` | `UNKNOWN`), validation results, and before/after rescheduling delta fields.
- **`disruptions`**: Resource outages (`room` | `faculty` | `equipment`), affected periods, and resolution state.
- **`background_jobs`**: Persistent async job tracking (`id`, `job_uuid`, `task_type`, `celery_task_id`, `status` [`QUEUED` | `RUNNING` | `VALIDATING` | `COMPLETED` | `FAILED` | `CANCELLED`], `stage`, `idempotency_key`, `payload_json`, `result_json`, `error_message`, `created_by`, `created_at`, `started_at`, `completed_at`).
- **`audit_logs`** & **`system_settings`**: Immutable audit history and persisted solver/system preferences.
