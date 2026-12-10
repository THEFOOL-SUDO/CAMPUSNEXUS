from collections import defaultdict
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, enforce_hod_department, require_roles
from app.database import get_db
from app.models import (
    Allocation,
    Availability,
    Batch,
    Building,
    Course,
    DAYS,
    Disruption,
    Equipment,
    Faculty,
    FacultyCourse,
    Floor,
    PERIODS,
    Room,
    RoomEquipment,
    Session,
)
from app.schemas import (
    AvailabilityBulkUpdate,
    BatchCreate,
    BatchUpdate,
    BuildingCreate,
    BuildingUpdate,
    CourseCreate,
    CourseUpdate,
    FacultyCreate,
    FacultyUpdate,
    RoomCreate,
    RoomGeometryUpdate,
    RoomUpdate,
)
from app.services.digital_twin_service import compute_digital_twin
from app.services.session_sync import derive_sessions_with_report, sync_all_sessions, sync_sessions_for_course
from app.services.timetable_service import get_active_version
from app.workspace import get_workspace

router = APIRouter(prefix="/api", tags=["Campus Data"])


def _serialize_room(db: DBSession, room: Room) -> Dict[str, Any]:
    eq_links = db.query(RoomEquipment).filter(RoomEquipment.room_id == room.id).all()
    eq_names = [link.equipment.name for link in eq_links if link.equipment]
    return {
        "id": room.id,
        "room_code": room.room_code,
        "name": room.name,
        "building": room.building,
        "floor": room.floor,
        "capacity": room.capacity,
        "room_type": room.room_type,
        "is_available": room.is_available,
        "unavailable_reason": room.unavailable_reason,
        "x_pos": room.x_pos,
        "y_pos": room.y_pos,
        "supported_subjects": room.supported_subjects_json or [],
        "equipment": sorted(eq_names),
        "is_synthetic": room.is_synthetic,
    }


def _sync_room_equipment(db: DBSession, room_id: int, equipment_names: List[str]) -> None:
    db.query(RoomEquipment).filter(RoomEquipment.room_id == room_id).delete()
    for name in set(n.strip() for n in equipment_names if n.strip()):
        eq = db.query(Equipment).filter(Equipment.name == name).first()
        if not eq:
            code = "EQ-" + "".join(ch for ch in name.upper() if ch.isalnum())[:8]
            eq = Equipment(code=code, name=name, category="Custom")
            db.add(eq)
            db.flush()
        db.add(RoomEquipment(room_id=room_id, equipment_id=eq.id, quantity=1, status="operational"))


def _serialize_faculty(db: DBSession, f: Faculty, active_alloc_counts: Dict[int, int]) -> Dict[str, Any]:
    links = db.query(FacultyCourse).filter(FacultyCourse.faculty_id == f.id).all()
    courses = [
        {"id": l.course.id, "course_code": l.course.course_code, "name": l.course.name}
        for l in links if l.course
    ]
    unavail = (
        db.query(Availability)
        .filter(
            Availability.resource_type == "faculty",
            Availability.resource_id == f.id,
            Availability.is_available == False,  # noqa: E712
        )
        .count()
    )
    return {
        "id": f.id,
        "faculty_code": f.faculty_code,
        "name": f.name,
        "email": f.email,
        "department": f.department,
        "specialization": f.specialization,
        "max_workload": f.max_workload,
        "is_active": f.is_active,
        "is_synthetic": f.is_synthetic,
        "assigned_courses": courses,
        "current_workload": active_alloc_counts.get(f.id, 0),
        "unavailable_slots_count": unavail,
    }


# ---------------- FACULTY ----------------
@router.get("/faculty")
def list_faculty(
    search: Optional[str] = None,
    department: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    q = db.query(Faculty).filter(Faculty.workspace == workspace)
    if department and department != "ALL":
        q = q.filter(Faculty.department == department)
    rows = q.order_by(Faculty.faculty_code.asc()).all()
    if search:
        s = search.lower()
        rows = [
            f for f in rows
            if s in f.name.lower() or s in f.faculty_code.lower() or s in f.specialization.lower()
        ]
    active = get_active_version(db, workspace=workspace)
    counts: Dict[int, int] = defaultdict(int)
    if active:
        for a in db.query(Allocation).filter(Allocation.version_id == active.id).all():
            counts[a.faculty_id] += 1
    return [_serialize_faculty(db, f, counts) for f in rows]


@router.post("/faculty", status_code=201)
def create_faculty(
    payload: FacultyCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    enforce_hod_department(actor, payload.department)
    if db.query(Faculty).filter(Faculty.faculty_code == payload.faculty_code).first():
        raise HTTPException(status_code=409, detail=f"Faculty code '{payload.faculty_code}' already exists.")
    f = Faculty(
        faculty_code=payload.faculty_code,
        name=payload.name,
        email=payload.email,
        department=payload.department,
        specialization=payload.specialization,
        max_workload=payload.max_workload,
        is_active=payload.is_active,
        is_synthetic=(workspace == "demo"),
        workspace=workspace,
    )
    db.add(f)
    db.flush()
    for cid in payload.course_ids:
        if db.query(Course).filter(Course.id == cid).first():
            db.add(FacultyCourse(faculty_id=f.id, course_id=cid, is_primary=False))
    sync_all_sessions(db)
    record_audit(db, "CREATE_FACULTY", "faculty", f"Added faculty {f.name} ({f.faculty_code})", entity_id=f.id)
    db.commit()
    return _serialize_faculty(db, f, {})


@router.put("/faculty/{faculty_id}")
def update_faculty(
    faculty_id: int,
    payload: FacultyUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    f = db.query(Faculty).filter(Faculty.id == faculty_id, Faculty.workspace == workspace).first()
    if not f:
        raise HTTPException(status_code=404, detail="Faculty member not found in active workspace.")
    enforce_hod_department(actor, payload.department or f.department)
    for field in ("name", "email", "department", "specialization", "max_workload", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(f, field, val)
    if payload.course_ids is not None:
        db.query(FacultyCourse).filter(FacultyCourse.faculty_id == f.id).delete()
        for cid in payload.course_ids:
            if db.query(Course).filter(Course.id == cid).first():
                db.add(FacultyCourse(faculty_id=f.id, course_id=cid, is_primary=False))
        sync_all_sessions(db)
    record_audit(db, "UPDATE_FACULTY", "faculty", f"Updated faculty {f.name} ({f.faculty_code})", entity_id=f.id)
    db.commit()
    return _serialize_faculty(db, f, {})


@router.delete("/faculty/{faculty_id}")
def delete_faculty(
    faculty_id: int,
    force: bool = Query(default=False),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    f = db.query(Faculty).filter(Faculty.id == faculty_id, Faculty.workspace == workspace).first()
    if not f:
        raise HTTPException(status_code=404, detail="Faculty member not found in active workspace.")
    enforce_hod_department(actor, f.department)
    deps = {
        "assigned_courses": db.query(FacultyCourse).filter(FacultyCourse.faculty_id == faculty_id).count(),
        "scheduled_sessions": db.query(Session).filter(Session.faculty_id == faculty_id).count(),
        "allocations": db.query(Allocation).filter(Allocation.faculty_id == faculty_id).count(),
    }
    if not force and sum(deps.values()) > 0:
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Cannot delete faculty '{f.name}' due to active dependencies.",
                "dependencies": deps,
            },
        )
    name, code = f.name, f.faculty_code
    db.delete(f)
    record_audit(
        db,
        "DELETE_FACULTY",
        "faculty",
        f"Removed faculty {name} ({code})",
        entity_id=faculty_id,
        workspace=workspace,
    )
    db.commit()
    return {"deleted": True, "id": faculty_id, "dependencies_cleared": deps}


# ---------------- ROOMS & LABS ----------------
@router.get("/rooms")
def list_rooms(
    room_type: Optional[str] = None,
    building: Optional[str] = None,
    search: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    q = db.query(Room).filter(Room.workspace == workspace)
    if room_type and room_type != "ALL":
        q = q.filter(Room.room_type == room_type)
    if building and building != "ALL":
        q = q.filter(Room.building == building)
    rows = q.order_by(Room.room_code.asc()).all()
    if search:
        s = search.lower()
        rows = [r for r in rows if s in r.name.lower() or s in r.room_code.lower() or s in r.building.lower()]
    return [_serialize_room(db, r) for r in rows]


@router.post("/rooms", status_code=201)
def create_room(
    payload: RoomCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    if db.query(Room).filter(Room.room_code == payload.room_code).first():
        raise HTTPException(status_code=409, detail=f"Room code '{payload.room_code}' already exists.")
    r = Room(
        room_code=payload.room_code,
        name=payload.name,
        building=payload.building,
        floor=payload.floor,
        capacity=payload.capacity,
        room_type=payload.room_type,
        is_available=payload.is_available,
        unavailable_reason=payload.unavailable_reason,
        x_pos=payload.x_pos,
        y_pos=payload.y_pos,
        supported_subjects_json=payload.supported_subjects,
        source="uploaded" if workspace == "real" else "estimated",
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(r)
    db.flush()
    _sync_room_equipment(db, r.id, payload.equipment_names)
    record_audit(db, "CREATE_ROOM", "room", f"Added {r.room_type} {r.name} ({r.room_code})", entity_id=r.id)
    db.commit()
    return _serialize_room(db, r)


@router.put("/rooms/{room_id}")
def update_room(
    room_id: int,
    payload: RoomUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    r = db.query(Room).filter(Room.id == room_id, Room.workspace == workspace).first()
    if not r:
        raise HTTPException(status_code=404, detail="Room not found in active workspace.")
    for field in ("name", "building", "floor", "capacity", "room_type", "is_available", "unavailable_reason"):
        val = getattr(payload, field)
        if val is not None:
            setattr(r, field, val)
    if payload.is_available is True and payload.unavailable_reason is None:
        r.unavailable_reason = None
    if payload.supported_subjects is not None:
        r.supported_subjects_json = payload.supported_subjects
    if payload.equipment_names is not None:
        _sync_room_equipment(db, r.id, payload.equipment_names)
    record_audit(db, "UPDATE_ROOM", "room", f"Updated room {r.name} ({r.room_code})", entity_id=r.id)
    db.commit()
    return _serialize_room(db, r)


@router.delete("/rooms/{room_id}")
def delete_room(
    room_id: int,
    force: bool = Query(default=False),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    r = db.query(Room).filter(Room.id == room_id, Room.workspace == workspace).first()
    if not r:
        raise HTTPException(status_code=404, detail="Room not found in active workspace.")
    deps = {
        "allocations": db.query(Allocation).filter(Allocation.room_id == room_id).count(),
        "open_disruptions": db.query(Disruption).filter(
            Disruption.resource_type == "room",
            Disruption.resource_id == room_id,
            Disruption.status.in_(["open", "proposed"]),
        ).count(),
    }
    if not force and sum(deps.values()) > 0:
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Cannot delete room '{r.name}' due to active timetable/disruption references.",
                "dependencies": deps,
            },
        )
    name, code = r.name, r.room_code
    db.delete(r)
    record_audit(
        db,
        "DELETE_ROOM",
        "room",
        f"Deleted room {name} ({code})",
        entity_id=room_id,
        workspace=workspace,
    )
    db.commit()
    return {"deleted": True, "id": room_id, "dependencies_cleared": deps}


# ---------------- BATCHES ----------------
@router.get("/batches")
def list_batches(
    department: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    q = db.query(Batch).filter(Batch.workspace == workspace)
    if department and department != "ALL":
        q = q.filter(Batch.department == department)
    rows = q.order_by(Batch.batch_code.asc()).all()
    ses_counts: Dict[int, int] = defaultdict(int)
    for s in db.query(Session).all():
        ses_counts[s.batch_id] += 1
    return [
        {
            "id": b.id,
            "batch_code": b.batch_code,
            "name": b.name,
            "department": b.department,
            "year": b.year,
            "strength": b.strength,
            "is_synthetic": b.is_synthetic,
            "weekly_sessions_count": ses_counts.get(b.id, 0),
        }
        for b in rows
    ]


@router.post("/batches", status_code=201)
def create_batch(
    payload: BatchCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    enforce_hod_department(actor, payload.department)
    if db.query(Batch).filter(Batch.batch_code == payload.batch_code).first():
        raise HTTPException(status_code=409, detail=f"Batch code '{payload.batch_code}' already exists.")
    b = Batch(
        batch_code=payload.batch_code,
        name=payload.name,
        department=payload.department,
        year=payload.year,
        strength=payload.strength,
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(b)
    db.flush()
    record_audit(db, "CREATE_BATCH", "batch", f"Created batch {b.batch_code} (strength {b.strength})", entity_id=b.id)
    db.commit()
    return {
        "id": b.id,
        "batch_code": b.batch_code,
        "name": b.name,
        "department": b.department,
        "year": b.year,
        "strength": b.strength,
        "is_synthetic": b.is_synthetic,
        "weekly_sessions_count": 0,
    }


@router.put("/batches/{batch_id}")
def update_batch(
    batch_id: int,
    payload: BatchUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    b = db.query(Batch).filter(Batch.id == batch_id, Batch.workspace == workspace).first()
    if not b:
        raise HTTPException(status_code=404, detail="Batch not found in active workspace.")
    enforce_hod_department(actor, payload.department or b.department)
    for field in ("name", "department", "year", "strength"):
        val = getattr(payload, field)
        if val is not None:
            setattr(b, field, val)
    record_audit(db, "UPDATE_BATCH", "batch", f"Updated batch {b.batch_code}", entity_id=b.id)
    db.commit()
    return {
        "id": b.id,
        "batch_code": b.batch_code,
        "name": b.name,
        "department": b.department,
        "year": b.year,
        "strength": b.strength,
        "is_synthetic": b.is_synthetic,
    }


@router.delete("/batches/{batch_id}")
def delete_batch(
    batch_id: int,
    force: bool = Query(default=False),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    b = db.query(Batch).filter(Batch.id == batch_id, Batch.workspace == workspace).first()
    if not b:
        raise HTTPException(status_code=404, detail="Batch not found in active workspace.")
    enforce_hod_department(actor, b.department)
    deps = {
        "scheduled_sessions": db.query(Session).filter(Session.batch_id == batch_id).count(),
        "allocations": db.query(Allocation).filter(Allocation.batch_id == batch_id).count(),
    }
    if not force and sum(deps.values()) > 0:
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Cannot delete batch '{b.batch_code}' while sessions/allocations reference it.",
                "dependencies": deps,
            },
        )
    code = b.batch_code
    db.delete(b)
    record_audit(
        db,
        "DELETE_BATCH",
        "batch",
        f"Deleted batch {code}",
        entity_id=batch_id,
        workspace=workspace,
    )
    db.commit()
    return {"deleted": True, "id": batch_id, "dependencies_cleared": deps}


# ---------------- COURSES ----------------
def _serialize_course(db: DBSession, c: Course) -> Dict[str, Any]:
    batch_map = {b.id: b for b in db.query(Batch).all()}
    b_ids = c.assigned_batch_ids_json or ([c.batch_id] if c.batch_id else [])
    batches = [
        {"id": bid, "batch_code": batch_map[bid].batch_code, "strength": batch_map[bid].strength}
        for bid in b_ids if bid in batch_map
    ]
    fac_links = db.query(FacultyCourse).filter(FacultyCourse.course_id == c.id).all()
    faculty = [
        {"id": l.faculty.id, "faculty_code": l.faculty.faculty_code, "name": l.faculty.name}
        for l in fac_links if l.faculty
    ]
    return {
        "id": c.id,
        "course_code": c.course_code,
        "name": c.name,
        "department": c.department,
        "weekly_hours": c.weekly_hours,
        "required_room_type": c.required_room_type,
        "required_equipment": c.required_equipment_json or [],
        "batch_ids": b_ids,
        "batches": batches,
        "faculty": faculty,
        "is_synthetic": c.is_synthetic,
    }


@router.get("/courses")
def list_courses(
    department: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    q = db.query(Course).filter(Course.workspace == workspace)
    if department and department != "ALL":
        q = q.filter(Course.department == department)
    rows = q.order_by(Course.course_code.asc()).all()
    return [_serialize_course(db, c) for c in rows]


@router.post("/courses", status_code=201)
def create_course(
    payload: CourseCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    enforce_hod_department(actor, payload.department)
    if db.query(Course).filter(Course.course_code == payload.course_code).first():
        raise HTTPException(status_code=409, detail=f"Course code '{payload.course_code}' already exists.")
    c = Course(
        course_code=payload.course_code,
        name=payload.name,
        department=payload.department,
        weekly_hours=payload.weekly_hours,
        required_room_type=payload.required_room_type,
        required_equipment_json=payload.required_equipment,
        batch_id=payload.batch_ids[0] if payload.batch_ids else None,
        assigned_batch_ids_json=payload.batch_ids,
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(c)
    db.flush()
    for idx, fid in enumerate(payload.faculty_ids):
        if db.query(Faculty).filter(Faculty.id == fid).first():
            db.add(FacultyCourse(faculty_id=fid, course_id=c.id, is_primary=(idx == 0)))
    db.flush()
    sync_sessions_for_course(db, c)
    record_audit(db, "CREATE_COURSE", "course", f"Created course {c.course_code} {c.name}", entity_id=c.id)
    db.commit()
    return _serialize_course(db, c)


@router.put("/courses/{course_id}")
def update_course(
    course_id: int,
    payload: CourseUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    c = db.query(Course).filter(Course.id == course_id, Course.workspace == workspace).first()
    if not c:
        raise HTTPException(status_code=404, detail="Course not found in active workspace.")
    enforce_hod_department(actor, payload.department or c.department)
    for field in ("name", "department", "weekly_hours", "required_room_type"):
        val = getattr(payload, field)
        if val is not None:
            setattr(c, field, val)
    if payload.required_equipment is not None:
        c.required_equipment_json = payload.required_equipment
    if payload.batch_ids is not None:
        c.assigned_batch_ids_json = payload.batch_ids
        c.batch_id = payload.batch_ids[0] if payload.batch_ids else None
    if payload.faculty_ids is not None:
        db.query(FacultyCourse).filter(FacultyCourse.course_id == c.id).delete()
        for idx, fid in enumerate(payload.faculty_ids):
            if db.query(Faculty).filter(Faculty.id == fid).first():
                db.add(FacultyCourse(faculty_id=fid, course_id=c.id, is_primary=(idx == 0)))
    db.flush()
    sync_sessions_for_course(db, c)
    record_audit(db, "UPDATE_COURSE", "course", f"Updated course {c.course_code}", entity_id=c.id)
    db.commit()
    return _serialize_course(db, c)


@router.delete("/courses/{course_id}")
def delete_course(
    course_id: int,
    force: bool = Query(default=False),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    c = db.query(Course).filter(Course.id == course_id, Course.workspace == workspace).first()
    if not c:
        raise HTTPException(status_code=404, detail="Course not found in active workspace.")
    enforce_hod_department(actor, c.department)
    deps = {
        "scheduled_sessions": db.query(Session).filter(Session.course_id == course_id).count(),
        "allocations": db.query(Allocation).filter(Allocation.course_id == course_id).count(),
        "faculty_links": db.query(FacultyCourse).filter(FacultyCourse.course_id == course_id).count(),
    }
    if not force and sum(deps.values()) > 0:
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Cannot delete course '{c.course_code}' while sessions/allocations reference it.",
                "dependencies": deps,
            },
        )
    code = c.course_code
    db.delete(c)
    record_audit(
        db,
        "DELETE_COURSE",
        "course",
        f"Deleted course {code}",
        entity_id=course_id,
        workspace=workspace,
    )
    db.commit()
    return {"deleted": True, "id": course_id, "dependencies_cleared": deps}


# ---------------- AVAILABILITY & RESOURCES ----------------
@router.get("/availability")
def get_availability(
    resource_type: str = Query(..., pattern="^(faculty|room)$"),
    resource_id: int = Query(...),
    db: DBSession = Depends(get_db),
):
    rows = (
        db.query(Availability)
        .filter(
            Availability.resource_type == resource_type,
            Availability.resource_id == resource_id,
        )
        .all()
    )
    by_slot = {(r.day, r.period): r for r in rows}
    grid = []
    for d in range(len(DAYS)):
        for p in PERIODS:
            rec = by_slot.get((d, p))
            grid.append({
                "day": d,
                "day_name": DAYS[d],
                "period": p,
                "is_available": rec.is_available if rec else True,
                "reason": rec.reason if rec else None,
            })
    return {"resource_type": resource_type, "resource_id": resource_id, "slots": grid}


@router.put("/availability")
def update_availability(payload: AvailabilityBulkUpdate, db: DBSession = Depends(get_db)):
    for slot in payload.slots:
        existing = (
            db.query(Availability)
            .filter(
                Availability.resource_type == slot.resource_type,
                Availability.resource_id == slot.resource_id,
                Availability.day == slot.day,
                Availability.period == slot.period,
            )
            .first()
        )
        if existing:
            existing.is_available = slot.is_available
            existing.reason = slot.reason
        else:
            db.add(
                Availability(
                    resource_type=slot.resource_type,
                    resource_id=slot.resource_id,
                    day=slot.day,
                    period=slot.period,
                    is_available=slot.is_available,
                    reason=slot.reason,
                )
            )
    record_audit(
        db,
        "UPDATE_AVAILABILITY",
        "availability",
        f"Updated {len(payload.slots)} availability slot(s)",
    )
    db.commit()
    return {"updated": len(payload.slots)}


@router.get("/resources")
def get_resources_inventory(
    day: Optional[int] = Query(default=None, ge=0, le=4),
    period: Optional[int] = Query(default=None, ge=1, le=8),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    rooms = (
        db.query(Room)
        .filter(Room.workspace == workspace)
        .order_by(Room.building.asc(), Room.floor.asc(), Room.room_code.asc())
        .all()
    )
    equipment = db.query(Equipment).order_by(Equipment.name.asc()).all()
    active = get_active_version(db, workspace=workspace)
    allocs = (
        db.query(Allocation).filter(Allocation.version_id == active.id).all() if active else []
    )

    usage_count: Dict[int, int] = defaultdict(int)
    slot_occ: Dict[int, Dict[str, Any]] = {}
    for a in allocs:
        usage_count[a.room_id] += 1
        if day is not None and period is not None and a.day == day and a.period == period:
            slot_occ[a.room_id] = {
                "course_code": a.course.course_code if a.course else "",
                "course_name": a.course.name if a.course else "",
                "batch_code": a.batch.batch_code if a.batch else "",
                "faculty_name": a.faculty.name if a.faculty else "",
            }

    serialized_rooms = []
    for r in rooms:
        item = _serialize_room(db, r)
        used = usage_count.get(r.id, 0)
        item["used_hours"] = used
        item["utilization_pct"] = round((used / 40.0) * 100, 1) if r.is_available else 0.0
        item["current_occupation"] = slot_occ.get(r.id)
        item["status"] = (
            "unavailable"
            if not r.is_available
            else ("occupied" if r.id in slot_occ else "available")
        )
        serialized_rooms.append(item)

    return {
        "rooms": serialized_rooms,
        "equipment_catalog": [{"id": e.id, "code": e.code, "name": e.name, "category": e.category} for e in equipment],
        "buildings": sorted({r.building for r in rooms}),
        "active_version_number": active.version_number if active else None,
    }


@router.get("/digital-twin")
def get_digital_twin(
    day: int = Query(default=0, ge=0, le=4),
    period: int = Query(default=1, ge=1, le=8),
    version_id: Optional[int] = None,
    building: Optional[str] = None,
    floor: Optional[int] = None,
    department: Optional[str] = None,
    room_type: Optional[str] = None,
    status: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return compute_digital_twin(
        db,
        day=day,
        period=period,
        version_id=version_id,
        building=building,
        floor=floor,
        department=department,
        room_type=room_type,
        status_filter=status,
        workspace=workspace,
    )


@router.post("/digital-twin/buildings", status_code=201)
def create_digital_twin_building(
    payload: BuildingCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    if db.query(Building).filter((Building.code == payload.code) | (Building.name == payload.name)).first():
        raise HTTPException(status_code=409, detail="Building code or name already exists.")
    b = Building(
        code=payload.code,
        name=payload.name,
        short_name=payload.short_name,
        description=payload.description,
        site_x=payload.site_x,
        site_z=payload.site_z,
        footprint_w=payload.footprint_w,
        footprint_d=payload.footprint_d,
        floor_height=payload.floor_height,
        schematic_floors=payload.schematic_floors,
        roof_type=payload.roof_type,
        facade_color=payload.facade_color,
        roof_color=payload.roof_color,
        source=payload.source,
        source_ref=payload.source_ref,
        source_date=payload.source_date,
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(b)
    db.flush()
    for fnum in range(1, payload.schematic_floors + 1):
        db.add(
            Floor(
                building_id=b.id,
                floor_number=fnum,
                label=f"Floor {fnum}",
                corridor_label=f"{b.short_name} — Level {fnum}",
                source=payload.source,
                source_ref=payload.source_ref,
                source_date=payload.source_date,
                workspace=workspace,
                is_synthetic=(workspace == "demo"),
            )
        )
    record_audit(
        db,
        "CREATE_BUILDING_GEOMETRY",
        "building",
        f"Added schematic building {b.name} ({b.source})",
        entity_id=b.id,
    )
    db.commit()
    return {"id": b.id, "code": b.code, "name": b.name, "source": b.source}


@router.put("/digital-twin/buildings/{building_id}")
def update_digital_twin_building(
    building_id: int,
    payload: BuildingUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    b = db.query(Building).filter(Building.id == building_id, Building.workspace == workspace).first()
    if not b:
        raise HTTPException(status_code=404, detail="Building not found in active workspace.")
    for field in (
        "name",
        "short_name",
        "description",
        "site_x",
        "site_z",
        "footprint_w",
        "footprint_d",
        "floor_height",
        "schematic_floors",
        "roof_type",
        "facade_color",
        "roof_color",
        "source",
        "source_ref",
        "source_date",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(b, field, val)
    record_audit(
        db,
        "UPDATE_BUILDING_GEOMETRY",
        "building",
        f"Updated 3D geometry for {b.name} (source={b.source})",
        entity_id=b.id,
    )
    db.commit()
    return {"updated": True, "id": b.id, "source": b.source}


@router.put("/digital-twin/rooms/{room_id}/geometry")
def update_digital_twin_room_geometry(
    room_id: int,
    payload: RoomGeometryUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    r = db.query(Room).filter(Room.id == room_id, Room.workspace == workspace).first()
    if not r:
        raise HTTPException(status_code=404, detail="Room not found in active workspace.")
    for field in ("wing", "x_pos", "y_pos", "capacity", "room_type", "source", "source_ref", "source_date"):
        val = getattr(payload, field)
        if val is not None:
            setattr(r, field, val)
    record_audit(
        db,
        "UPDATE_ROOM_GEOMETRY",
        "room",
        f"Updated geometry/metadata for {r.name} (source={r.source})",
        entity_id=r.id,
    )
    db.commit()
    return {"updated": True, "id": r.id, "source": r.source}


@router.get("/search")
def global_search(
    q: str = Query(..., min_length=1),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    term = q.lower().strip()
    rooms = [
        {"type": "room", "id": r.id, "title": r.name, "subtitle": f"{r.room_code} • {r.building} • Cap {r.capacity}", "route": "/resources"}
        for r in db.query(Room).filter(Room.workspace == workspace).all()
        if term in r.name.lower() or term in r.room_code.lower() or term in r.building.lower()
    ][:6]
    faculty = [
        {"type": "faculty", "id": f.id, "title": f.name, "subtitle": f"{f.faculty_code} • {f.department}", "route": "/faculty"}
        for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()
        if term in f.name.lower() or term in f.faculty_code.lower() or term in f.department.lower()
    ][:6]
    courses = [
        {"type": "course", "id": c.id, "title": f"{c.course_code} — {c.name}", "subtitle": f"{c.department} • {c.weekly_hours}h/wk", "route": "/courses"}
        for c in db.query(Course).filter(Course.workspace == workspace).all()
        if term in c.name.lower() or term in c.course_code.lower()
    ][:6]
    batches = [
        {"type": "batch", "id": b.id, "title": b.batch_code, "subtitle": f"{b.name} • {b.strength} students", "route": "/batches"}
        for b in db.query(Batch).filter(Batch.workspace == workspace).all()
        if term in b.batch_code.lower() or term in b.name.lower()
    ][:4]
    return {"query": q, "workspace": workspace, "results": rooms + faculty + courses + batches}


@router.post("/courses/derive-sessions")
def api_derive_sessions(
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "department_coordinator")),
    db: DBSession = Depends(get_db),
):
    return derive_sessions_with_report(db, workspace=workspace)
