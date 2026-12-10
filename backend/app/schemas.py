from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, field_validator


class SolverWeights(BaseModel):
    faculty_idle_gap: int = Field(default=10, ge=0, le=100)
    workload_balance: int = Field(default=8, ge=0, le=100)
    consecutive_sessions: int = Field(default=12, ge=0, le=100)
    room_changes: int = Field(default=6, ge=0, le=100)
    capacity_fit: int = Field(default=4, ge=0, le=100)
    week_distribution: int = Field(default=7, ge=0, le=100)
    disruption_change_penalty: int = Field(default=100, ge=10, le=500)


class FacultyBase(BaseModel):
    faculty_code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=128)
    email: str = Field(..., min_length=5, max_length=160)
    department: str = Field(..., min_length=2, max_length=64)
    specialization: str = Field(..., min_length=2, max_length=160)
    max_workload: int = Field(default=16, ge=1, le=40)
    is_active: bool = True


class FacultyCreate(FacultyBase):
    course_ids: List[int] = Field(default_factory=list)


class FacultyUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=128)
    email: Optional[str] = Field(default=None, min_length=5, max_length=160)
    department: Optional[str] = Field(default=None, min_length=2, max_length=64)
    specialization: Optional[str] = Field(default=None, min_length=2, max_length=160)
    max_workload: Optional[int] = Field(default=None, ge=1, le=40)
    is_active: Optional[bool] = None
    course_ids: Optional[List[int]] = None


class FacultyOut(FacultyBase):
    id: int
    is_synthetic: bool
    assigned_courses: List[Dict[str, Any]] = Field(default_factory=list)
    current_workload: int = 0
    unavailable_slots_count: int = 0

    model_config = {"from_attributes": True}


class RoomBase(BaseModel):
    room_code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=128)
    building: str = Field(..., min_length=2, max_length=128)
    floor: int = Field(default=1, ge=0, le=20)
    capacity: int = Field(..., ge=5, le=500)
    room_type: str = Field(default="classroom")
    is_available: bool = True
    unavailable_reason: Optional[str] = None
    x_pos: int = Field(default=0, ge=0)
    y_pos: int = Field(default=0, ge=0)
    supported_subjects: List[str] = Field(default_factory=list)
    equipment_names: List[str] = Field(default_factory=list)

    @field_validator("room_type")
    @classmethod
    def validate_room_type(cls, v: str) -> str:
        allowed = {"classroom", "laboratory", "seminar_hall"}
        if v not in allowed:
            raise ValueError(f"room_type must be one of {sorted(allowed)}")
        return v


class RoomCreate(RoomBase):
    pass


class RoomUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=128)
    building: Optional[str] = None
    floor: Optional[int] = Field(default=None, ge=0, le=20)
    capacity: Optional[int] = Field(default=None, ge=5, le=500)
    room_type: Optional[str] = None
    is_available: Optional[bool] = None
    unavailable_reason: Optional[str] = None
    supported_subjects: Optional[List[str]] = None
    equipment_names: Optional[List[str]] = None

    @field_validator("room_type")
    @classmethod
    def validate_room_type(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in {"classroom", "laboratory", "seminar_hall"}:
            raise ValueError("room_type must be classroom, laboratory, or seminar_hall")
        return v


class RoomOut(BaseModel):
    id: int
    room_code: str
    name: str
    building: str
    floor: int
    capacity: int
    room_type: str
    is_available: bool
    unavailable_reason: Optional[str]
    x_pos: int
    y_pos: int
    supported_subjects: List[str] = Field(default_factory=list)
    equipment: List[str] = Field(default_factory=list)
    is_synthetic: bool

    model_config = {"from_attributes": True}


class BatchBase(BaseModel):
    batch_code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=128)
    department: str = Field(..., min_length=2, max_length=64)
    year: int = Field(..., ge=1, le=5)
    strength: int = Field(..., ge=5, le=300)


class BatchCreate(BatchBase):
    pass


class BatchUpdate(BaseModel):
    name: Optional[str] = None
    department: Optional[str] = None
    year: Optional[int] = Field(default=None, ge=1, le=5)
    strength: Optional[int] = Field(default=None, ge=5, le=300)


class BatchOut(BatchBase):
    id: int
    is_synthetic: bool
    weekly_sessions_count: int = 0

    model_config = {"from_attributes": True}


class CourseBase(BaseModel):
    course_code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=160)
    department: str = Field(..., min_length=2, max_length=64)
    weekly_hours: int = Field(..., ge=1, le=12)
    required_room_type: str = Field(default="classroom")
    required_equipment: List[str] = Field(default_factory=list)
    batch_ids: List[int] = Field(default_factory=list)
    faculty_ids: List[int] = Field(default_factory=list)

    @field_validator("required_room_type")
    @classmethod
    def validate_req_room_type(cls, v: str) -> str:
        allowed = {"classroom", "laboratory", "seminar_hall"}
        if v not in allowed:
            raise ValueError(f"required_room_type must be one of {sorted(allowed)}")
        return v


class CourseCreate(CourseBase):
    pass


class CourseUpdate(BaseModel):
    name: Optional[str] = None
    department: Optional[str] = None
    weekly_hours: Optional[int] = Field(default=None, ge=1, le=12)
    required_room_type: Optional[str] = None
    required_equipment: Optional[List[str]] = None
    batch_ids: Optional[List[int]] = None
    faculty_ids: Optional[List[int]] = None


class CourseOut(BaseModel):
    id: int
    course_code: str
    name: str
    department: str
    weekly_hours: int
    required_room_type: str
    required_equipment: List[str] = Field(default_factory=list)
    batch_ids: List[int] = Field(default_factory=list)
    batches: List[Dict[str, Any]] = Field(default_factory=list)
    faculty: List[Dict[str, Any]] = Field(default_factory=list)
    is_synthetic: bool

    model_config = {"from_attributes": True}


class AvailabilitySlotUpdate(BaseModel):
    resource_type: str
    resource_id: int
    day: int = Field(..., ge=0, le=4)
    period: int = Field(..., ge=1, le=8)
    is_available: bool
    reason: Optional[str] = None

    @field_validator("resource_type")
    @classmethod
    def validate_resource_type(cls, v: str) -> str:
        if v not in {"faculty", "room"}:
            raise ValueError("resource_type must be 'faculty' or 'room'")
        return v


class AvailabilityBulkUpdate(BaseModel):
    slots: List[AvailabilitySlotUpdate]


class GenerateRequest(BaseModel):
    label: str = Field(default="Optimized Campus Timetable", max_length=160)
    timeout_seconds: int = Field(default=15, ge=1, le=60)
    activate_if_valid: bool = True
    blocked_periods: List[int] = Field(default_factory=list)
    academic_year_id: Optional[int] = None
    semester_id: Optional[int] = None
    scope_department: Optional[str] = None
    weights: SolverWeights = Field(default_factory=SolverWeights)


class ValidateRequest(BaseModel):
    version_id: Optional[int] = None


class DisruptionCreate(BaseModel):
    title: Optional[str] = None
    disruption_type: str
    resource_type: str
    resource_id: int
    reason: str = Field(..., min_length=3, max_length=500)
    severity: str = Field(default="high")
    start_day: int = Field(default=0, ge=0, le=4)
    end_day: int = Field(default=4, ge=0, le=4)
    affected_periods: List[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5, 6, 7, 8])

    @field_validator("disruption_type")
    @classmethod
    def validate_disruption_type(cls, v: str) -> str:
        allowed = {
            "classroom_unavailable",
            "laboratory_unavailable",
            "faculty_leave",
            "equipment_failure",
            "maintenance",
        }
        if v not in allowed:
            raise ValueError(f"disruption_type must be one of {sorted(allowed)}")
        return v

    @field_validator("resource_type")
    @classmethod
    def validate_res_type(cls, v: str) -> str:
        if v not in {"room", "faculty", "equipment"}:
            raise ValueError("resource_type must be room, faculty, or equipment")
        return v


class RescheduleRequest(BaseModel):
    disruption_id: Optional[int] = None
    # Inline disruption creation support if disruption_id is omitted
    disruption: Optional[DisruptionCreate] = None
    timeout_seconds: int = Field(default=15, ge=1, le=60)
    auto_approve: bool = False
    weights: SolverWeights = Field(default_factory=SolverWeights)


class ApproveVersionRequest(BaseModel):
    version_id: int
    disruption_id: Optional[int] = None


class RollbackRequest(BaseModel):
    target_version_id: int
    reason: str = Field(default="Administrator initiated version rollback", min_length=3)


class CopilotChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    history: List[Dict[str, str]] = Field(default_factory=list)
    context: Dict[str, Any] = Field(default_factory=dict)


class DemoScenarioRequest(BaseModel):
    scenario: str  # cse_lab_maintenance | classroom_maintenance | faculty_leave | infeasible_scenario | reset


class SettingsUpdate(BaseModel):
    weights: Optional[SolverWeights] = None
    solver_timeout_seconds: Optional[int] = Field(default=None, ge=1, le=60)
    institution_label: Optional[str] = None


class AsyncGenerateJobRequest(GenerateRequest):
    idempotency_key: Optional[str] = None


class AsyncRescheduleJobRequest(RescheduleRequest):
    idempotency_key: Optional[str] = None


class WhatIfSimulationRequest(BaseModel):
    title: str = Field(default="Hypothetical Resource Outage Simulation", max_length=160)
    room_ids: List[int] = Field(default_factory=list)
    faculty_ids: List[int] = Field(default_factory=list)
    timeout_seconds: int = Field(default=15, ge=1, le=60)
    weights: SolverWeights = Field(default_factory=SolverWeights)
    idempotency_key: Optional[str] = None


class AsyncReportJobRequest(BaseModel):
    report_type: str = Field(default="weekly_timetable")
    format: str = Field(default="pdf", pattern="^(pdf|csv)$")
    idempotency_key: Optional[str] = None


class BulkImportJobRequest(BaseModel):
    entity_type: str = Field(..., pattern="^(rooms|faculty)$")
    csv_content: str = Field(..., min_length=5)
    idempotency_key: Optional[str] = None


class BuildingCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=128)
    short_name: str = Field(..., min_length=2, max_length=32)
    description: str = ""
    site_x: int = 0
    site_z: float = 0.0
    footprint_w: float = Field(default=20.0, ge=6.0, le=80.0)
    footprint_d: float = Field(default=10.0, ge=6.0, le=80.0)
    floor_height: float = Field(default=3.8, ge=2.5, le=8.0)
    schematic_floors: int = Field(default=3, ge=1, le=10)
    roof_type: str = Field(default="terracotta_hip")
    facade_color: str = Field(default="#F3EFE6")
    roof_color: str = Field(default="#A6523B")
    source: str = Field(default="estimated")
    source_ref: Optional[str] = None
    source_date: Optional[str] = None

    @field_validator("source")
    @classmethod
    def validate_source(cls, v: str) -> str:
        if v not in {"verified", "estimated", "uploaded"}:
            raise ValueError("source must be verified, estimated, or uploaded")
        return v


class BuildingUpdate(BaseModel):
    name: Optional[str] = None
    short_name: Optional[str] = None
    description: Optional[str] = None
    site_x: Optional[int] = None
    site_z: Optional[float] = None
    footprint_w: Optional[float] = Field(default=None, ge=6.0, le=80.0)
    footprint_d: Optional[float] = Field(default=None, ge=6.0, le=80.0)
    floor_height: Optional[float] = Field(default=None, ge=2.5, le=8.0)
    schematic_floors: Optional[int] = Field(default=None, ge=1, le=10)
    roof_type: Optional[str] = None
    facade_color: Optional[str] = None
    roof_color: Optional[str] = None
    source: Optional[str] = None
    source_ref: Optional[str] = None
    source_date: Optional[str] = None

    @field_validator("source")
    @classmethod
    def validate_opt_source(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in {"verified", "estimated", "uploaded"}:
            raise ValueError("source must be verified, estimated, or uploaded")
        return v


class RoomGeometryUpdate(BaseModel):
    wing: Optional[str] = None
    x_pos: Optional[int] = Field(default=None, ge=0, le=20)
    y_pos: Optional[int] = Field(default=None, ge=0, le=20)
    capacity: Optional[int] = Field(default=None, ge=5, le=500)
    room_type: Optional[str] = None
    source: Optional[str] = None
    source_ref: Optional[str] = None
    source_date: Optional[str] = None

    @field_validator("source")
    @classmethod
    def validate_rm_source(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in {"verified", "estimated", "uploaded"}:
            raise ValueError("source must be verified, estimated, or uploaded")
        return v
