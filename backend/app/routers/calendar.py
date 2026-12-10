import csv
from io import StringIO
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, enforce_hod_department, require_roles
from app.database import get_db
from app.models import (
    AcademicYear,
    BatchCalendar,
    CalendarEvent,
    CalendarException,
    Department,
    PERIODS,
    PERIOD_LABELS,
    Semester,
    WorkingDayPattern,
)
from app.services.calendar_import_service import (
    analyze_calendar_workbook,
    build_calendar_template_xlsx,
    commit_analyzed_calendar,
)
from app.services.calendar_service import (
    _serialize_event,
    _serialize_year,
    compute_planning_readiness,
    ensure_demo_calendar_seeded,
    get_effective_schedule_for_date,
    preview_calendar_impact,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api", tags=["Academic Calendar & Planning"])


class AcademicYearCreate(BaseModel):
    code: str = Field(..., min_length=3, max_length=32)
    name: str = Field(..., min_length=3, max_length=128)
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_active: bool = True


class SemesterCreate(BaseModel):
    academic_year_id: int
    code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=128)
    parity: str = Field(default="odd", pattern="^(odd|even)$")
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_active: bool = False


class WorkingPatternCreate(BaseModel):
    academic_year_id: int
    semester_id: Optional[int] = None
    name: str = Field(..., min_length=2, max_length=128)
    working_days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])
    periods_per_day: int = Field(default=8, ge=4, le=10)
    department: Optional[str] = None


class CalendarEventCreate(BaseModel):
    academic_year_id: Optional[int] = None
    semester_id: Optional[int] = None
    title: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=48)
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_full_day: bool = True
    affected_periods: List[int] = Field(default_factory=lambda: list(PERIODS))
    recurrence_rule: Optional[str] = None
    department: Optional[str] = None
    year_of_study: Optional[int] = Field(default=None, ge=1, le=4)
    batch_calendar_id: Optional[int] = None
    is_shared_holiday: bool = False
    affected_batch_ids: List[int] = Field(default_factory=list)
    affected_room_ids: List[int] = Field(default_factory=list)
    blocks_regular_classes: bool = False
    follows_weekday_pattern: Optional[int] = Field(default=None, ge=0, le=4)
    notes: str = ""


class CalendarExceptionCreate(BaseModel):
    event_id: int
    exception_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    action: str = Field(default="skip", pattern="^(skip|reschedule_date|override_periods)$")
    replacement_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    override_periods: List[int] = Field(default_factory=list)
    reason: str = ""


class ImpactPreviewRequest(BaseModel):
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    blocks_regular_classes: bool = True
    affected_periods: List[int] = Field(default_factory=lambda: list(PERIODS))
    affected_room_ids: List[int] = Field(default_factory=list)
    department: Optional[str] = None


@router.get("/calendar/years")
def api_list_years(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    ensure_demo_calendar_seeded(db, workspace)
    years = db.query(AcademicYear).filter(AcademicYear.workspace == workspace).order_by(AcademicYear.start_date.desc()).all()
    patterns = db.query(WorkingDayPattern).filter(WorkingDayPattern.workspace == workspace).all()
    return {
        "years": [_serialize_year(y) for y in years],
        "patterns": [
            {
                "id": p.id,
                "academic_year_id": p.academic_year_id,
                "semester_id": p.semester_id,
                "name": p.name,
                "working_days": p.working_days_json,
                "periods_per_day": p.periods_per_day,
                "department": p.department,
            }
            for p in patterns
        ],
    }


@router.post("/calendar/years")
def api_create_year(
    req: AcademicYearCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin")),
    db: DBSession = Depends(get_db),
):
    if req.is_active:
        for y in db.query(AcademicYear).filter(AcademicYear.workspace == workspace).all():
            y.is_active = False
    ay = AcademicYear(
        code=req.code.strip(),
        name=req.name.strip(),
        start_date=req.start_date,
        end_date=req.end_date,
        is_active=req.is_active,
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(ay)
    db.flush()
    record_audit(db, action="CREATE_ACADEMIC_YEAR", entity_type="academic_year", entity_id=ay.id, actor=actor.full_name, summary=f"Created academic year {ay.name}", workspace=workspace)
    db.commit()
    db.refresh(ay)
    return _serialize_year(ay)


@router.post("/calendar/semesters")
def api_create_semester(
    req: SemesterCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin")),
    db: DBSession = Depends(get_db),
):
    ay = db.query(AcademicYear).filter(AcademicYear.id == req.academic_year_id, AcademicYear.workspace == workspace).first()
    if not ay:
        raise HTTPException(status_code=404, detail="Academic year not found in active workspace.")
    sem = Semester(
        academic_year_id=ay.id,
        code=req.code.strip(),
        name=req.name.strip(),
        parity=req.parity,
        start_date=req.start_date,
        end_date=req.end_date,
        is_active=req.is_active,
        workspace=workspace,
    )
    db.add(sem)
    db.commit()
    db.refresh(sem)
    return {"id": sem.id, "code": sem.code, "name": sem.name, "parity": sem.parity}


@router.post("/calendar/patterns")
def api_create_pattern(
    req: WorkingPatternCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    enforce_hod_department(actor, req.department)
    pat = WorkingDayPattern(
        academic_year_id=req.academic_year_id,
        semester_id=req.semester_id,
        name=req.name.strip(),
        working_days_json=req.working_days,
        periods_per_day=req.periods_per_day,
        period_timings_json=dict(PERIOD_LABELS),
        department=req.department,
        workspace=workspace,
    )
    db.add(pat)
    db.commit()
    return {"id": pat.id, "name": pat.name, "working_days": pat.working_days_json}


@router.get("/calendar/events")
def api_list_events(
    category: Optional[str] = None,
    department: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    ensure_demo_calendar_seeded(db, workspace)
    q = db.query(CalendarEvent).filter(CalendarEvent.workspace == workspace)
    if category and category != "ALL":
        q = q.filter(CalendarEvent.category == category)
    if department and department != "ALL":
        q = q.filter((CalendarEvent.department == department) | (CalendarEvent.department.is_(None)))
    rows = q.order_by(CalendarEvent.start_date.asc(), CalendarEvent.id.asc()).all()
    return [_serialize_event(ev) for ev in rows]


@router.post("/calendar/events")
def api_create_event(
    req: CalendarEventCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    enforce_hod_department(actor, req.department)
    ev = CalendarEvent(
        academic_year_id=req.academic_year_id,
        semester_id=req.semester_id,
        title=req.title.strip(),
        category=req.category,
        start_date=req.start_date,
        end_date=req.end_date,
        is_full_day=req.is_full_day,
        affected_periods_json=req.affected_periods,
        recurrence_rule=req.recurrence_rule,
        department=req.department,
        year_of_study=req.year_of_study,
        batch_calendar_id=req.batch_calendar_id,
        is_shared_holiday=req.is_shared_holiday,
        affected_batch_ids_json=req.affected_batch_ids,
        affected_room_ids_json=req.affected_room_ids,
        blocks_regular_classes=req.blocks_regular_classes,
        follows_weekday_pattern=req.follows_weekday_pattern,
        notes=req.notes,
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
        created_by=actor.full_name,
    )
    db.add(ev)
    db.flush()
    record_audit(db, action="CREATE_CALENDAR_EVENT", entity_type="calendar_event", entity_id=ev.id, actor=actor.full_name, summary=f"Created calendar event '{ev.title}' ({ev.start_date}..{ev.end_date})", workspace=workspace)
    db.commit()
    db.refresh(ev)
    return _serialize_event(ev)


@router.delete("/calendar/events/{event_id}")
def api_delete_event(
    event_id: int,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    ev = db.query(CalendarEvent).filter(CalendarEvent.id == event_id, CalendarEvent.workspace == workspace).first()
    if not ev:
        raise HTTPException(status_code=404, detail="Calendar event not found.")
    enforce_hod_department(actor, ev.department)
    title = ev.title
    db.delete(ev)
    record_audit(db, action="DELETE_CALENDAR_EVENT", entity_type="calendar_event", entity_id=event_id, actor=actor.full_name, summary=f"Removed calendar event '{title}'", workspace=workspace)
    db.commit()
    return {"deleted": True, "id": event_id}


@router.post("/calendar/exceptions")
def api_create_exception(
    req: CalendarExceptionCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    ev = db.query(CalendarEvent).filter(CalendarEvent.id == req.event_id, CalendarEvent.workspace == workspace).first()
    if not ev:
        raise HTTPException(status_code=404, detail="Parent calendar event not found.")
    enforce_hod_department(actor, ev.department)
    ex = CalendarException(
        event_id=ev.id,
        exception_date=req.exception_date,
        action=req.action,
        replacement_date=req.replacement_date,
        override_periods_json=req.override_periods,
        reason=req.reason,
        workspace=workspace,
    )
    ev.version_tag += 1
    db.add(ex)
    db.commit()
    return {"id": ex.id, "event_id": ev.id, "exception_date": ex.exception_date, "action": ex.action}


@router.get("/calendar/effective-schedule")
def api_effective_schedule(
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
    version_id: Optional[int] = None,
    department: Optional[str] = None,
    batch_id: Optional[int] = None,
    faculty_id: Optional[int] = None,
    year_of_study: Optional[int] = Query(default=None, ge=1, le=4),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return get_effective_schedule_for_date(
        db,
        date_str=date,
        workspace=workspace,
        version_id=version_id,
        department=department,
        batch_id=batch_id,
        faculty_id=faculty_id,
        year_of_study=year_of_study,
    )


@router.post("/calendar/impact-preview")
def api_calendar_impact_preview(
    req: ImpactPreviewRequest,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return preview_calendar_impact(
        db,
        start_date=req.start_date,
        end_date=req.end_date,
        blocks_regular_classes=req.blocks_regular_classes,
        affected_periods=req.affected_periods,
        affected_room_ids=req.affected_room_ids,
        department=req.department,
        workspace=workspace,
    )


@router.get("/calendar/export")
def api_export_calendar_csv(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    ensure_demo_calendar_seeded(db, workspace)
    rows = db.query(CalendarEvent).filter(CalendarEvent.workspace == workspace).order_by(CalendarEvent.start_date.asc()).all()
    buf = StringIO()
    writer = csv.writer(buf)
    writer.writerow(["title", "category", "start_date", "end_date", "is_full_day", "blocks_regular_classes", "department", "follows_weekday_pattern", "notes"])
    for ev in rows:
        writer.writerow([
            ev.title,
            ev.category,
            ev.start_date,
            ev.end_date,
            ev.is_full_day,
            ev.blocks_regular_classes,
            ev.department or "ALL",
            ev.follows_weekday_pattern if ev.follows_weekday_pattern is not None else "",
            ev.notes,
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="campusnexus_{workspace}_calendar.csv"'},
    )


@router.get("/planning/readiness")
def api_planning_readiness(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    return compute_planning_readiness(db, workspace)


class CalendarPlanCommitRequest(BaseModel):
    plan: Dict[str, Any]
    replace_existing_year_events: bool = True


@router.get("/calendar/template")
def api_calendar_template():
    data = build_calendar_template_xlsx()
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="campusnexus_calendar_template.xlsx"'},
    )


@router.post("/calendar/analyze-excel")
async def api_analyze_calendar_excel(
    file: UploadFile = File(...),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    filename = file.filename or "academic_calendar.xlsx"
    content = await file.read()
    try:
        return analyze_calendar_workbook(db, filename=filename, content=content, workspace=workspace)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/calendar/commit-excel")
def api_commit_calendar_excel(
    req: CalendarPlanCommitRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    if not req.plan or "detected_academic_year" not in req.plan:
        raise HTTPException(status_code=400, detail="Invalid analyzed calendar plan payload.")
    return commit_analyzed_calendar(
        db,
        plan=req.plan,
        replace_existing_year_events=req.replace_existing_year_events,
        workspace=workspace,
        actor_name=actor.full_name,
    )


class DepartmentCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=160)
    hod_name: Optional[str] = None


class BatchCalendarCreate(BaseModel):
    academic_year_id: int
    semester_id: Optional[int] = None
    year_of_study: int = Field(..., ge=1, le=4)
    department: str = Field(..., min_length=2, max_length=64)
    batch_id: Optional[int] = None
    title: str = Field(..., min_length=3, max_length=160)
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    working_days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])


@router.get("/departments")
def api_list_departments(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    ensure_demo_calendar_seeded(db, workspace)
    rows = db.query(Department).filter(Department.workspace == workspace).order_by(Department.code.asc()).all()
    return [{"id": d.id, "code": d.code, "name": d.name, "hod_name": d.hod_name, "is_synthetic": d.is_synthetic} for d in rows]


@router.post("/departments")
def api_create_department(
    req: DepartmentCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    code = req.code.strip().upper()
    if db.query(Department).filter(Department.workspace == workspace, Department.code == code).first():
        raise HTTPException(status_code=409, detail=f"Department '{code}' already exists.")
    dept = Department(code=code, name=req.name.strip(), hod_name=req.hod_name, workspace=workspace, is_synthetic=(workspace == "demo"))
    db.add(dept)
    record_audit(db, action="CREATE_DEPARTMENT", entity_type="department", actor=actor.username, summary=f"Created department {code}", workspace=workspace)
    db.commit()
    db.refresh(dept)
    return {"id": dept.id, "code": dept.code, "name": dept.name, "hod_name": dept.hod_name}


@router.get("/calendar/batch-calendars")
def api_list_batch_calendars(
    year_of_study: Optional[int] = None,
    department: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    ensure_demo_calendar_seeded(db, workspace)
    q = db.query(BatchCalendar).filter(BatchCalendar.workspace == workspace)
    if year_of_study:
        q = q.filter(BatchCalendar.year_of_study == year_of_study)
    if department and department != "ALL":
        q = q.filter(BatchCalendar.department == department)
    rows = q.order_by(BatchCalendar.year_of_study.asc(), BatchCalendar.department.asc()).all()
    return [
        {
            "id": bc.id,
            "academic_year_id": bc.academic_year_id,
            "semester_id": bc.semester_id,
            "year_of_study": bc.year_of_study,
            "department": bc.department,
            "batch_id": bc.batch_id,
            "title": bc.title,
            "start_date": bc.start_date,
            "end_date": bc.end_date,
            "working_days": bc.working_days_json,
            "is_active": bc.is_active,
        }
        for bc in rows
    ]


@router.post("/calendar/batch-calendars")
def api_create_batch_calendar(
    req: BatchCalendarCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    enforce_hod_department(actor, req.department)
    ay = db.query(AcademicYear).filter(AcademicYear.id == req.academic_year_id, AcademicYear.workspace == workspace).first()
    if not ay:
        raise HTTPException(status_code=404, detail="AcademicYear not found in workspace.")
    bc = BatchCalendar(
        academic_year_id=ay.id,
        semester_id=req.semester_id,
        year_of_study=req.year_of_study,
        department=req.department.strip(),
        batch_id=req.batch_id,
        title=req.title.strip(),
        start_date=req.start_date,
        end_date=req.end_date,
        working_days_json=req.working_days,
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(bc)
    record_audit(db, action="CREATE_BATCH_CALENDAR", entity_type="batch_calendar", actor=actor.username, summary=f"Created cohort calendar '{bc.title}'", workspace=workspace)
    db.commit()
    db.refresh(bc)
    return {"id": bc.id, "title": bc.title, "year_of_study": bc.year_of_study, "department": bc.department}
