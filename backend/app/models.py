from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
PERIODS = [1, 2, 3, 4, 5, 6, 7, 8]
PERIOD_LABELS = {
    1: "08:30 – 09:20",
    2: "09:20 – 10:10",
    3: "10:30 – 11:20",
    4: "11:20 – 12:10",
    5: "13:00 – 13:50",
    6: "13:50 – 14:40",
    7: "14:55 – 15:45",
    8: "15:45 – 16:35",
}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Faculty(Base):
    __tablename__ = "faculty"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    faculty_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    email: Mapped[str] = mapped_column(String(160), nullable=False)
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    specialization: Mapped[str] = mapped_column(String(160), nullable=False)
    max_workload: Mapped[int] = mapped_column(Integer, nullable=False, default=16)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    courses: Mapped[List["FacultyCourse"]] = relationship(
        back_populates="faculty", cascade="all, delete-orphan"
    )
    sessions: Mapped[List["Session"]] = relationship(back_populates="faculty")


class Building(Base):
    __tablename__ = "buildings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    short_name: Mapped[str] = mapped_column(String(32), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    wing_layout: Mapped[str] = mapped_column(String(64), nullable=False, default="double_loaded_corridor")
    site_x: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    site_y: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    site_z: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    footprint_w: Mapped[float] = mapped_column(Float, nullable=False, default=22.0)
    footprint_d: Mapped[float] = mapped_column(Float, nullable=False, default=11.0)
    floor_height: Mapped[float] = mapped_column(Float, nullable=False, default=3.8)
    schematic_floors: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    roof_type: Mapped[str] = mapped_column(String(32), nullable=False, default="terracotta_hip")
    facade_color: Mapped[str] = mapped_column(String(16), nullable=False, default="#F3EFE6")
    roof_color: Mapped[str] = mapped_column(String(16), nullable=False, default="#A6523B")
    window_density: Mapped[int] = mapped_column(Integer, nullable=False, default=6)
    source: Mapped[str] = mapped_column(String(24), nullable=False, default="estimated")  # verified | estimated | uploaded
    source_ref: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    source_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    floors: Mapped[List["Floor"]] = relationship(
        back_populates="building", cascade="all, delete-orphan"
    )


class Floor(Base):
    __tablename__ = "floors"
    __table_args__ = (
        UniqueConstraint("building_id", "floor_number", name="uq_building_floor"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    building_id: Mapped[int] = mapped_column(ForeignKey("buildings.id", ondelete="CASCADE"), nullable=False, index=True)
    floor_number: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str] = mapped_column(String(64), nullable=False)
    corridor_label: Mapped[str] = mapped_column(String(128), nullable=False, default="Central Corridor")
    svg_width: Mapped[int] = mapped_column(Integer, nullable=False, default=820)
    svg_height: Mapped[int] = mapped_column(Integer, nullable=False, default=380)
    source: Mapped[str] = mapped_column(String(24), nullable=False, default="estimated")
    source_ref: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    source_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    building: Mapped["Building"] = relationship(back_populates="floors")


class Room(Base):
    __tablename__ = "rooms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    room_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    building: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    floor: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    building_id: Mapped[Optional[int]] = mapped_column(ForeignKey("buildings.id", ondelete="SET NULL"), nullable=True)
    floor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("floors.id", ondelete="SET NULL"), nullable=True)
    capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    room_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)  # classroom | laboratory | seminar_hall
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    unavailable_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    x_pos: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    y_pos: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    wing: Mapped[str] = mapped_column(String(16), nullable=False, default="north")
    width_units: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    depth_units: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    source: Mapped[str] = mapped_column(String(24), nullable=False, default="estimated")
    source_ref: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    source_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    supported_subjects_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    equipment_links: Mapped[List["RoomEquipment"]] = relationship(
        back_populates="room", cascade="all, delete-orphan"
    )


class Equipment(Base):
    __tablename__ = "equipment"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, default="General")

    room_links: Mapped[List["RoomEquipment"]] = relationship(
        back_populates="equipment", cascade="all, delete-orphan"
    )


class RoomEquipment(Base):
    __tablename__ = "room_equipment"
    __table_args__ = (
        UniqueConstraint("room_id", "equipment_id", name="uq_room_equipment"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), nullable=False, index=True)
    equipment_id: Mapped[int] = mapped_column(ForeignKey("equipment.id", ondelete="CASCADE"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="operational")

    room: Mapped["Room"] = relationship(back_populates="equipment_links")
    equipment: Mapped["Equipment"] = relationship(back_populates="room_links")


class Batch(Base):
    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    strength: Mapped[int] = mapped_column(Integer, nullable=False)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    sessions: Mapped[List["Session"]] = relationship(back_populates="batch")


class Course(Base):
    __tablename__ = "courses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    weekly_hours: Mapped[int] = mapped_column(Integer, nullable=False)
    required_room_type: Mapped[str] = mapped_column(String(32), nullable=False, default="classroom")
    required_equipment_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    batch_id: Mapped[Optional[int]] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"), nullable=True)
    assigned_batch_ids_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    faculty_links: Mapped[List["FacultyCourse"]] = relationship(
        back_populates="course", cascade="all, delete-orphan"
    )
    sessions: Mapped[List["Session"]] = relationship(
        back_populates="course", cascade="all, delete-orphan"
    )


class FacultyCourse(Base):
    __tablename__ = "faculty_courses"
    __table_args__ = (
        UniqueConstraint("faculty_id", "course_id", name="uq_faculty_course"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    faculty_id: Mapped[int] = mapped_column(ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    faculty: Mapped["Faculty"] = relationship(back_populates="courses")
    course: Mapped["Course"] = relationship(back_populates="faculty_links")


class Availability(Base):
    __tablename__ = "availabilities"
    __table_args__ = (
        UniqueConstraint("resource_type", "resource_id", "day", "period", name="uq_resource_slot"),
        Index("ix_avail_lookup", "resource_type", "resource_id", "day", "period"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    resource_type: Mapped[str] = mapped_column(String(16), nullable=False)  # faculty | room
    resource_id: Mapped[int] = mapped_column(Integer, nullable=False)
    day: Mapped[int] = mapped_column(Integer, nullable=False)  # 0..4
    period: Mapped[int] = mapped_column(Integer, nullable=False)  # 1..8
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)


class Session(Base):
    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="CASCADE"), nullable=False, index=True)
    faculty_id: Mapped[int] = mapped_column(ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False, index=True)
    session_index: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    required_room_type: Mapped[str] = mapped_column(String(32), nullable=False, default="classroom")
    required_equipment_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    is_lab: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)

    course: Mapped["Course"] = relationship(back_populates="sessions")
    batch: Mapped["Batch"] = relationship(back_populates="sessions")
    faculty: Mapped["Faculty"] = relationship(back_populates="sessions")


class TimetableVersion(Base):
    __tablename__ = "timetable_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    version_number: Mapped[int] = mapped_column(Integer, unique=True, nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft")
    solver_status: Mapped[str] = mapped_column(String(32), nullable=False, default="UNKNOWN")
    objective_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    solve_time_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    allocated_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unallocated_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hard_violations: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    soft_penalty: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    validation_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    validation_errors_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    explanation_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    weights_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    parent_version_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    academic_year_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    semester_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_by: Mapped[str] = mapped_column(String(64), nullable=False, default="Administrator")
    approved_by: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    edit_notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    activated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    allocations: Mapped[List["Allocation"]] = relationship(
        back_populates="version", cascade="all, delete-orphan"
    )


class Allocation(Base):
    __tablename__ = "allocations"
    __table_args__ = (
        Index("ix_alloc_version_slot", "version_id", "day", "period"),
        Index("ix_alloc_version_room", "version_id", "room_id", "day", "period"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    version_id: Mapped[int] = mapped_column(ForeignKey("timetable_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="CASCADE"), nullable=False)
    faculty_id: Mapped[int] = mapped_column(ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), nullable=False)
    day: Mapped[int] = mapped_column(Integer, nullable=False)
    period: Mapped[int] = mapped_column(Integer, nullable=False)
    is_changed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    change_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    previous_room_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    previous_day: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    previous_period: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    version: Mapped["TimetableVersion"] = relationship(back_populates="allocations")
    session: Mapped["Session"] = relationship()
    course: Mapped["Course"] = relationship()
    batch: Mapped["Batch"] = relationship()
    faculty: Mapped["Faculty"] = relationship()
    room: Mapped["Room"] = relationship()


class Disruption(Base):
    __tablename__ = "disruptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    disruption_type: Mapped[str] = mapped_column(String(48), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(32), nullable=False)  # room | faculty | equipment
    resource_id: Mapped[int] = mapped_column(Integer, nullable=False)
    resource_label: Mapped[str] = mapped_column(String(128), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(24), nullable=False, default="high")
    start_day: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    end_day: Mapped[int] = mapped_column(Integer, nullable=False, default=4)
    affected_periods_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=lambda: [1, 2, 3, 4, 5, 6, 7, 8])
    affected_sessions_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="open")  # open | proposed | resolved | failed | reverted
    proposed_version_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    resolved_version_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(48), nullable=False)
    entity_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    actor: Mapped[str] = mapped_column(String(64), nullable=False, default="Administrator")
    summary: Mapped[str] = mapped_column(String(255), nullable=False)
    details_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    value_json: Mapped[Any] = mapped_column(JSON, nullable=False, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BackgroundJob(Base):
    __tablename__ = "background_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_uuid: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    task_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    celery_task_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="QUEUED", index=True)
    stage: Mapped[str] = mapped_column(String(255), nullable=False, default="Queued in Redis broker")
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    payload_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    result_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[str] = mapped_column(String(64), nullable=False, default="Administrator")
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class ImportBatch(Base):
    __tablename__ = "import_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_uuid: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    dataset_kind: Mapped[str] = mapped_column(String(48), nullable=False, default="multi_sheet")
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    uploader: Mapped[str] = mapped_column(String(64), nullable=False, default="Administrator")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PREVIEWED", index=True)
    dry_run: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    duplicate_policy: Mapped[str] = mapped_column(String(24), nullable=False, default="skip")
    sheet_names_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    mapping_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    summary_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    errors_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class UserAccount(Base):
    __tablename__ = "user_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(128), nullable=False)
    email: Mapped[str] = mapped_column(String(128), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="campus_admin", index=True)
    department: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    faculty_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    batch_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    roll_number: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    must_reset_password: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    target_role: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, index=True)
    target_department: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    target_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    target_batch_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    dedupe_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    priority: Mapped[str] = mapped_column(String(24), nullable=False, default="normal")
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False, default="system")
    deep_link: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class AcademicYear(Base):
    __tablename__ = "academic_years"
    __table_args__ = (
        UniqueConstraint("workspace", "code", name="uq_academic_year_ws_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)  # YYYY-MM-DD
    end_date: Mapped[str] = mapped_column(String(16), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    semesters: Mapped[List["Semester"]] = relationship(
        back_populates="academic_year", cascade="all, delete-orphan"
    )
    events: Mapped[List["CalendarEvent"]] = relationship(
        back_populates="academic_year", cascade="all, delete-orphan"
    )


class Semester(Base):
    __tablename__ = "semesters"
    __table_args__ = (
        UniqueConstraint("academic_year_id", "code", name="uq_semester_year_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    academic_year_id: Mapped[int] = mapped_column(
        ForeignKey("academic_years.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code: Mapped[str] = mapped_column(String(32), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    parity: Mapped[str] = mapped_column(String(16), nullable=False, default="odd")  # odd | even
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)
    end_date: Mapped[str] = mapped_column(String(16), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    academic_year: Mapped["AcademicYear"] = relationship(back_populates="semesters")


class WorkingDayPattern(Base):
    __tablename__ = "working_day_patterns"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    academic_year_id: Mapped[int] = mapped_column(
        ForeignKey("academic_years.id", ondelete="CASCADE"), nullable=False, index=True
    )
    semester_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("semesters.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    working_days_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=lambda: [0, 1, 2, 3, 4])
    periods_per_day: Mapped[int] = mapped_column(Integer, nullable=False, default=8)
    period_timings_json: Mapped[Dict[str, str]] = mapped_column(JSON, nullable=False, default=lambda: dict(PERIOD_LABELS))
    department: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CalendarEvent(Base):
    __tablename__ = "calendar_events"
    __table_args__ = (
        Index("ix_calendar_events_ws_dates", "workspace", "start_date", "end_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    academic_year_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("academic_years.id", ondelete="SET NULL"), nullable=True, index=True
    )
    semester_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("semesters.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)
    end_date: Mapped[str] = mapped_column(String(16), nullable=False)
    is_full_day: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    affected_periods_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=lambda: list(PERIODS))
    recurrence_rule: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)  # e.g., NONE | WEEKLY | MONTHLY
    department: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    year_of_study: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)  # 1..4 cohort scope
    batch_calendar_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    is_shared_holiday: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    affected_batch_ids_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    affected_room_ids_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    blocks_regular_classes: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    follows_weekday_pattern: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # 0..4 for special working day
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    version_tag: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_by: Mapped[str] = mapped_column(String(64), nullable=False, default="Administrator")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    academic_year: Mapped[Optional["AcademicYear"]] = relationship(back_populates="events")
    exceptions: Mapped[List["CalendarException"]] = relationship(
        back_populates="event", cascade="all, delete-orphan"
    )


class CalendarException(Base):
    __tablename__ = "calendar_exceptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[int] = mapped_column(
        ForeignKey("calendar_events.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exception_date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(32), nullable=False, default="skip")  # skip | reschedule_date | override_periods
    replacement_date: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    override_periods_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    event: Mapped["CalendarEvent"] = relationship(back_populates="exceptions")


class TimetableDraft(Base):
    __tablename__ = "timetable_drafts"
    __table_args__ = (
        Index("ix_drafts_ws_status", "workspace", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    draft_uuid: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    base_version_id: Mapped[int] = mapped_column(
        ForeignKey("timetable_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    department_scope: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    allocations_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    undo_stack_summary_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    validation_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    validation_errors_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="editing")  # editing | validated | published | discarded
    created_by: Mapped[str] = mapped_column(String(64), nullable=False, default="Administrator")
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class OptimizationMetricSnapshot(Base):
    __tablename__ = "optimization_metric_snapshots"
    __table_args__ = (
        Index("ix_snapshots_ws_ver", "workspace", "version_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("timetable_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    trigger_type: Mapped[str] = mapped_column(String(32), nullable=False, default="generate")  # generate | reschedule | studio_publish | baseline
    solver_status: Mapped[str] = mapped_column(String(32), nullable=False, default="UNKNOWN")
    unresolved_conflicts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    classroom_utilization_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    lab_utilization_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    building_utilization_json: Mapped[Dict[str, float]] = mapped_column(JSON, nullable=False, default=dict)
    seat_utilization_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    runtime_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    queue_wait_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    disruption_to_activation_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    allocation_efficiency_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    hard_constraints_satisfied: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    soft_objective_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class Department(Base):
    __tablename__ = "departments"
    __table_args__ = (UniqueConstraint("workspace", "code", name="uq_department_ws_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    hod_name: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BatchCalendar(Base):
    __tablename__ = "batch_calendars"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    academic_year_id: Mapped[int] = mapped_column(
        ForeignKey("academic_years.id", ondelete="CASCADE"), nullable=False, index=True
    )
    semester_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("semesters.id", ondelete="SET NULL"), nullable=True
    )
    year_of_study: Mapped[int] = mapped_column(Integer, nullable=False, default=1)  # 1..4
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    batch_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)
    end_date: Mapped[str] = mapped_column(String(16), nullable=False)
    working_days_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=lambda: [0, 1, 2, 3, 4])
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Syllabus(Base):
    __tablename__ = "syllabi"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    academic_year_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    semester_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    year_of_study: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    batch_id: Mapped[Optional[int]] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    faculty_id: Mapped[Optional[int]] = mapped_column(ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    semester_start_date: Mapped[str] = mapped_column(String(16), nullable=False, default="2026-07-15")
    semester_end_date: Mapped[str] = mapped_column(String(16), nullable=False, default="2026-12-18")
    total_planned_hours: Mapped[float] = mapped_column(Float, nullable=False, default=45.0)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    units: Mapped[List["SyllabusUnit"]] = relationship(
        back_populates="syllabus", cascade="all, delete-orphan", order_by="SyllabusUnit.unit_number"
    )


class SyllabusUnit(Base):
    __tablename__ = "syllabus_units"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    syllabus_id: Mapped[int] = mapped_column(ForeignKey("syllabi.id", ondelete="CASCADE"), nullable=False, index=True)
    unit_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    planned_hours: Mapped[float] = mapped_column(Float, nullable=False, default=9.0)
    planned_completion_date: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)

    syllabus: Mapped["Syllabus"] = relationship(back_populates="units")
    topics: Mapped[List["SyllabusTopic"]] = relationship(
        back_populates="unit", cascade="all, delete-orphan", order_by="SyllabusTopic.id"
    )


class SyllabusTopic(Base):
    __tablename__ = "syllabus_topics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("syllabus_units.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    planned_hours: Mapped[float] = mapped_column(Float, nullable=False, default=2.0)
    hours_spent: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    planned_status: Mapped[str] = mapped_column(String(24), nullable=False, default="planned")  # planned | in_progress | completed
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    planned_completion_date: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    completed_date: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    updated_by_faculty_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    updated_by_name: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    remarks: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    unit: Mapped["SyllabusUnit"] = relationship(back_populates="topics")


class SyllabusProgressLog(Base):
    __tablename__ = "syllabus_progress_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    syllabus_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("syllabus_topics.id", ondelete="CASCADE"), nullable=False, index=True)
    faculty_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    actor_name: Mapped[str] = mapped_column(String(128), nullable=False)
    previous_completed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    new_completed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    hours_logged: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    remarks: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class FacultyLeave(Base):
    __tablename__ = "faculty_leaves"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    faculty_id: Mapped[int] = mapped_column(ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False, index=True)
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)
    end_date: Mapped[str] = mapped_column(String(16), nullable=False)
    is_full_day: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    affected_periods_json: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=lambda: list(PERIODS))
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    attachment_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    is_emergency: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending", index=True)  # pending | approved | rejected | cancelled
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    review_notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class SubstituteAllocation(Base):
    __tablename__ = "substitute_allocations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    leave_id: Mapped[int] = mapped_column(ForeignKey("faculty_leaves.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False)
    date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    day: Mapped[int] = mapped_column(Integer, nullable=False)
    period: Mapped[int] = mapped_column(Integer, nullable=False)
    course_id: Mapped[int] = mapped_column(Integer, nullable=False)
    batch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    room_id: Mapped[int] = mapped_column(Integer, nullable=False)
    original_faculty_id: Mapped[int] = mapped_column(Integer, nullable=False)
    substitute_faculty_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    syllabus_actual_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    syllabus_expected_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    syllabus_deficit_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    urgency_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    candidates_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    validation_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="proposed", index=True)  # proposed | approved | rejected | published
    approved_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    published_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ScheduleException(Base):
    __tablename__ = "schedule_exceptions"
    __table_args__ = (Index("ix_sched_exc_ws_date", "workspace", "date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    version_id: Mapped[int] = mapped_column(ForeignKey("timetable_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    date: Mapped[str] = mapped_column(String(16), nullable=False)
    day: Mapped[int] = mapped_column(Integer, nullable=False)
    period: Mapped[int] = mapped_column(Integer, nullable=False)
    exception_type: Mapped[str] = mapped_column(String(32), nullable=False)  # substitute | room_change | cancelled | rescheduled
    original_faculty_id: Mapped[int] = mapped_column(Integer, nullable=False)
    new_faculty_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    original_room_id: Mapped[int] = mapped_column(Integer, nullable=False)
    new_room_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    source_ref: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_by: Mapped[str] = mapped_column(String(128), nullable=False, default="System")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class StudentReport(Base):
    __tablename__ = "student_reports"
    __table_args__ = (Index("ix_reports_ws_dept", "workspace", "department"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    report_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    department: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    batch_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    course_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    student_user_id: Mapped[int] = mapped_column(ForeignKey("user_accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    student_name_snapshot: Mapped[str] = mapped_column(String(128), nullable=False)
    student_roll_snapshot: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    category: Mapped[str] = mapped_column(String(48), nullable=False)  # faculty_absent | class_not_conducted | timetable_mismatch | room_unavailable | schedule_issue | other
    incident_date: Mapped[str] = mapped_column(String(16), nullable=False)
    period: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="submitted", index=True)  # submitted | under_review | action_required | resolved | rejected
    rejection_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    hod_internal_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ReportIdentityAccessLog(Base):
    __tablename__ = "report_identity_access_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("student_reports.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    accessor_username: Mapped[str] = mapped_column(String(64), nullable=False)
    accessor_role: Mapped[str] = mapped_column(String(32), nullable=False)
    accessor_department: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    reason: Mapped[str] = mapped_column(String(255), nullable=False, default="HOD investigation")
    accessed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class DailySyncRun(Base):
    __tablename__ = "daily_sync_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    sync_date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    timezone_name: Mapped[str] = mapped_column(String(48), nullable=False, default="Asia/Kolkata")
    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="no_changes")  # no_changes | proposed | published | issue_flagged | failed
    affected_sessions_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    proposals_created: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    notifications_sent: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    details_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    triggered_by: Mapped[str] = mapped_column(String(64), nullable=False, default="celery_beat_0600_ist")
    ran_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class NotificationPreference(Base):
    __tablename__ = "notification_preferences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("user_accounts.id", ondelete="CASCADE"), unique=True, nullable=False)
    in_app_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    email_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    emergency_immediate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class EmailDelivery(Base):
    __tablename__ = "email_deliveries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    recipient_email: Mapped[str] = mapped_column(String(160), nullable=False)
    recipient_role: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    body_preview: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False, default="system")
    delivery_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")  # smtp | simulated
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated", index=True)  # sent | simulated | failed | retrying
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    last_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class ImportedDocument(Base):
    __tablename__ = "imported_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    doc_uuid: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo", index=True)
    import_kind: Mapped[str] = mapped_column(String(32), nullable=False)  # timetable | calendar | faculty | syllabus
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_ext: Mapped[str] = mapped_column(String(16), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extractor_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="deterministic")  # deterministic | gemini_multimodal | gemini_assisted
    extracted_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    warnings_json: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="extracted")  # extracted | draft_saved | committed | rejected
    uploaded_by: Mapped[str] = mapped_column(String(128), nullable=False, default="Administrator")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class DemoExecution(Base):
    __tablename__ = "demo_executions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    exec_uuid: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    workspace: Mapped[str] = mapped_column(String(24), nullable=False, default="demo")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="running")
    current_step: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_steps: Mapped[int] = mapped_column(Integer, nullable=False, default=18)
    steps_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    started_by: Mapped[str] = mapped_column(String(128), nullable=False, default="Administrator")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
