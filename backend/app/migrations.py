from typing import Iterable, Tuple
from sqlalchemy import Engine, text

from app.database import Base


def _add_missing_columns(conn, table: str, specs: Iterable[Tuple[str, str]]) -> None:
    existing = {
        row[1]
        for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()
    }
    for col_name, col_sql in specs:
        if col_name not in existing:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_sql}"))


def run_safe_migrations(engine: Engine) -> None:
    """
    Create new tables and add missing columns to existing SQLite tables safely
    without dropping or modifying existing records.
    """
    Base.metadata.create_all(bind=engine)

    with engine.begin() as conn:
        _add_missing_columns(
            conn,
            "buildings",
            [
                ("site_z", "FLOAT NOT NULL DEFAULT 0.0"),
                ("footprint_w", "FLOAT NOT NULL DEFAULT 22.0"),
                ("footprint_d", "FLOAT NOT NULL DEFAULT 11.0"),
                ("floor_height", "FLOAT NOT NULL DEFAULT 3.8"),
                ("schematic_floors", "INTEGER NOT NULL DEFAULT 3"),
                ("roof_type", "VARCHAR(32) NOT NULL DEFAULT 'terracotta_hip'"),
                ("facade_color", "VARCHAR(16) NOT NULL DEFAULT '#F3EFE6'"),
                ("roof_color", "VARCHAR(16) NOT NULL DEFAULT '#A6523B'"),
                ("window_density", "INTEGER NOT NULL DEFAULT 6"),
                ("source", "VARCHAR(24) NOT NULL DEFAULT 'estimated'"),
                ("source_ref", "VARCHAR(255)"),
                ("source_date", "VARCHAR(32)"),
                ("workspace", "VARCHAR(24) NOT NULL DEFAULT 'demo'"),
            ],
        )
        _add_missing_columns(
            conn,
            "floors",
            [
                ("source", "VARCHAR(24) NOT NULL DEFAULT 'estimated'"),
                ("source_ref", "VARCHAR(255)"),
                ("source_date", "VARCHAR(32)"),
                ("workspace", "VARCHAR(24) NOT NULL DEFAULT 'demo'"),
            ],
        )
        _add_missing_columns(
            conn,
            "rooms",
            [
                ("building_id", "INTEGER"),
                ("floor_id", "INTEGER"),
                ("wing", "VARCHAR(16) NOT NULL DEFAULT 'north'"),
                ("width_units", "FLOAT NOT NULL DEFAULT 1.0"),
                ("depth_units", "FLOAT NOT NULL DEFAULT 1.0"),
                ("source", "VARCHAR(24) NOT NULL DEFAULT 'estimated'"),
                ("source_ref", "VARCHAR(255)"),
                ("source_date", "VARCHAR(32)"),
                ("workspace", "VARCHAR(24) NOT NULL DEFAULT 'demo'"),
            ],
        )
        for tbl in (
            "faculty",
            "batches",
            "courses",
            "sessions",
            "timetable_versions",
            "disruptions",
            "audit_logs",
            "background_jobs",
        ):
            _add_missing_columns(conn, tbl, [("workspace", "VARCHAR(24) NOT NULL DEFAULT 'demo'")])

        _add_missing_columns(
            conn,
            "timetable_versions",
            [
                ("academic_year_id", "INTEGER"),
                ("semester_id", "INTEGER"),
                ("created_by", "VARCHAR(64) NOT NULL DEFAULT 'Administrator'"),
                ("approved_by", "VARCHAR(64)"),
                ("edit_notes", "VARCHAR(255)"),
            ],
        )
        _add_missing_columns(
            conn,
            "user_accounts",
            [
                ("faculty_id", "INTEGER"),
                ("batch_id", "INTEGER"),
                ("roll_number", "VARCHAR(32)"),
                ("must_reset_password", "BOOLEAN NOT NULL DEFAULT 0"),
            ],
        )
        _add_missing_columns(
            conn,
            "notifications",
            [
                ("target_user_id", "INTEGER"),
                ("target_batch_id", "INTEGER"),
                ("dedupe_key", "VARCHAR(128)"),
                ("priority", "VARCHAR(24) NOT NULL DEFAULT 'normal'"),
            ],
        )
        _add_missing_columns(
            conn,
            "calendar_events",
            [
                ("year_of_study", "INTEGER"),
                ("batch_calendar_id", "INTEGER"),
                ("is_shared_holiday", "BOOLEAN NOT NULL DEFAULT 0"),
            ],
        )

        # Performance indexes derived from hot query patterns
        for idx_sql in (
            "CREATE INDEX IF NOT EXISTS ix_alloc_ver_room_slot ON allocations(version_id, room_id, day, period)",
            "CREATE INDEX IF NOT EXISTS ix_alloc_ver_day_period ON allocations(version_id, day, period)",
            "CREATE INDEX IF NOT EXISTS ix_sessions_ws_course ON sessions(workspace, course_id)",
            "CREATE INDEX IF NOT EXISTS ix_disruptions_ws_status ON disruptions(workspace, status)",
            "CREATE INDEX IF NOT EXISTS ix_notifications_ws_read ON notifications(workspace, is_read)",
            "CREATE INDEX IF NOT EXISTS ix_calendar_events_ws_dates ON calendar_events(workspace, start_date, end_date)",
            "CREATE INDEX IF NOT EXISTS ix_drafts_ws_status ON timetable_drafts(workspace, status)",
            "CREATE INDEX IF NOT EXISTS ix_snapshots_ws_ver ON optimization_metric_snapshots(workspace, version_id)",
            "CREATE INDEX IF NOT EXISTS ix_sched_exc_ws_date ON schedule_exceptions(workspace, date)",
            "CREATE INDEX IF NOT EXISTS ix_reports_ws_dept ON student_reports(workspace, department)",
        ):
            conn.execute(text(idx_sql))
