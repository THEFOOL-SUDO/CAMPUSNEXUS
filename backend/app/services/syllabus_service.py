import threading
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, role_tier
from app.models import (
    AcademicYear,
    Batch,
    Course,
    Faculty,
    FacultyCourse,
    Semester,
    Syllabus,
    SyllabusProgressLog,
    SyllabusTopic,
    SyllabusUnit,
)

_SYLLABUS_SEED_LOCK = threading.Lock()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def compute_syllabus_metrics(syl: Syllabus, ref_date: Optional[str] = None) -> Dict[str, Any]:
    today_str = ref_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    topics: List[SyllabusTopic] = []
    for unit in syl.units:
        topics.extend(unit.topics)

    total_topics = len(topics)
    completed_topics = sum(1 for t in topics if t.is_completed)
    total_hours = sum(float(t.planned_hours or 0.0) for t in topics)
    completed_hours = sum(float(t.planned_hours or 0.0) for t in topics if t.is_completed)

    if total_hours > 0:
        actual_pct = round((completed_hours / total_hours) * 100.0, 1)
        calc_method = "hours_weighted"
    elif total_topics > 0:
        actual_pct = round((completed_topics / total_topics) * 100.0, 1)
        calc_method = "topic_count_fallback"
    else:
        actual_pct = 0.0
        calc_method = "no_topics_defined"

    # Expected completion derived honestly from semester dates
    try:
        s_dt = datetime.strptime(syl.semester_start_date, "%Y-%m-%d").date()
        e_dt = datetime.strptime(syl.semester_end_date, "%Y-%m-%d").date()
        r_dt = datetime.strptime(today_str, "%Y-%m-%d").date()
        total_span = max(1, (e_dt - s_dt).days)
        elapsed = max(0, min(total_span, (r_dt - s_dt).days))
        expected_pct = round((elapsed / total_span) * 100.0, 1)
    except Exception:
        expected_pct = 50.0

    # Fallback check if reference date precedes semester start in demo mode -> show topic-date expectation
    dated_topics = [t for t in topics if t.planned_completion_date]
    if expected_pct == 0.0 and dated_topics:
        due_cnt = sum(1 for t in dated_topics if (t.planned_completion_date or "") <= today_str)
        expected_pct = round((due_cnt / len(dated_topics)) * 100.0, 1)

    deficit_pct = round(expected_pct - actual_pct, 1)
    overdue_topics = [
        t for t in topics
        if not t.is_completed and t.planned_completion_date and t.planned_completion_date < today_str
    ]

    return {
        "actual_completion_pct": actual_pct,
        "expected_completion_pct": expected_pct,
        "deficit_pct": deficit_pct,
        "calculation_method": calc_method,
        "total_planned_hours": round(total_hours, 1),
        "completed_hours": round(completed_hours, 1),
        "total_topics": total_topics,
        "completed_topics": completed_topics,
        "pending_topics": total_topics - completed_topics,
        "overdue_topics_count": len(overdue_topics),
    }


def serialize_syllabus(db: DBSession, syl: Syllabus, include_units: bool = True, ref_date: Optional[str] = None) -> Dict[str, Any]:
    course = db.query(Course).filter(Course.id == syl.course_id).first()
    fac = db.query(Faculty).filter(Faculty.id == syl.faculty_id).first() if syl.faculty_id else None
    batch = db.query(Batch).filter(Batch.id == syl.batch_id).first() if syl.batch_id else None
    metrics = compute_syllabus_metrics(syl, ref_date=ref_date)

    data: Dict[str, Any] = {
        "id": syl.id,
        "workspace": syl.workspace,
        "academic_year_id": syl.academic_year_id,
        "semester_id": syl.semester_id,
        "department": syl.department,
        "year_of_study": syl.year_of_study,
        "batch_id": syl.batch_id,
        "batch_code": batch.batch_code if batch else None,
        "course_id": syl.course_id,
        "course_code": course.course_code if course else None,
        "course_name": course.name if course else None,
        "faculty_id": syl.faculty_id,
        "faculty_name": fac.name if fac else None,
        "title": syl.title,
        "semester_start_date": syl.semester_start_date,
        "semester_end_date": syl.semester_end_date,
        "is_synthetic": syl.is_synthetic,
        "updated_at": syl.updated_at.isoformat() if syl.updated_at else None,
        **metrics,
    }
    if include_units:
        data["units"] = [
            {
                "id": u.id,
                "unit_number": u.unit_number,
                "title": u.title,
                "planned_hours": u.planned_hours,
                "planned_completion_date": u.planned_completion_date,
                "topics": [
                    {
                        "id": t.id,
                        "unit_id": t.unit_id,
                        "title": t.title,
                        "planned_hours": t.planned_hours,
                        "hours_spent": t.hours_spent,
                        "planned_status": t.planned_status,
                        "is_completed": t.is_completed,
                        "planned_completion_date": t.planned_completion_date,
                        "completed_date": t.completed_date,
                        "updated_by_name": t.updated_by_name,
                        "remarks": t.remarks,
                        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
                    }
                    for t in u.topics
                ],
            }
            for u in syl.units
        ]
    return data


def ensure_demo_syllabi_seeded(db: DBSession, workspace: str) -> None:
    """Seed clearly flagged synthetic syllabus structures ONLY for Demo workspace."""
    if workspace != "demo":
        return
    with _SYLLABUS_SEED_LOCK:
        if db.query(Syllabus).filter(Syllabus.workspace == "demo").count() > 0:
            return
        courses = db.query(Course).filter(Course.workspace == "demo").order_by(Course.id.asc()).all()
        if not courses:
            return
        ay = db.query(AcademicYear).filter(AcademicYear.workspace == "demo", AcademicYear.is_active == True).first()  # noqa: E712
        sem = db.query(Semester).filter(Semester.workspace == "demo", Semester.is_active == True).first()  # noqa: E712
        sem_start = sem.start_date if sem else "2026-07-15"
        sem_end = sem.end_date if sem else "2026-12-18"

        for c_idx, course in enumerate(courses[:12]):
            link = (
                db.query(FacultyCourse)
                .filter(FacultyCourse.course_id == course.id)
                .order_by(FacultyCourse.is_primary.desc())
                .first()
            )
            batch_ids = list(course.assigned_batch_ids_json or [])
            if not batch_ids and course.batch_id:
                batch_ids = [course.batch_id]
            batch = db.query(Batch).filter(Batch.id == batch_ids[0]).first() if batch_ids else None
            fac = db.query(Faculty).filter(Faculty.id == link.faculty_id).first() if link else None

            syl = Syllabus(
                academic_year_id=ay.id if ay else None,
                semester_id=sem.id if sem else None,
                department=course.department,
                year_of_study=batch.year if batch else 2,
                batch_id=batch.id if batch else None,
                course_id=course.id,
                faculty_id=fac.id if fac else None,
                title=f"{course.course_code} — {course.name} (Synthetic Demo)",
                semester_start_date=sem_start,
                semester_end_date=sem_end,
                total_planned_hours=30.0,
                workspace="demo",
                is_synthetic=True,
            )
            db.add(syl)
            db.flush()

            # Make first CSE course lag deliberately (3/10 topics) so syllabus-deficit priority has real contrast!
            completed_target = 3 if (course.department == "CSE" and c_idx % 2 == 0) else 7
            topic_counter = 0
            for u_num in range(1, 4):
                unit = SyllabusUnit(
                    syllabus_id=syl.id,
                    unit_number=u_num,
                    title=f"Unit {u_num}: Core {course.name} Concepts ({u_num})",
                    planned_hours=10.0,
                    planned_completion_date=f"2026-0{6 + u_num}-25",
                )
                db.add(unit)
                db.flush()
                for t_num in range(1, 4):
                    topic_counter += 1
                    is_done = topic_counter <= completed_target
                    due_mo = f"2026-0{6 + u_num}-{10 + t_num * 5}"
                    db.add(
                        SyllabusTopic(
                            unit_id=unit.id,
                            title=f"{course.course_code} U{u_num}.{t_num} — Module Topic {t_num}",
                            planned_hours=3.0 if t_num < 3 else 4.0,
                            hours_spent=(3.0 if t_num < 3 else 4.0) if is_done else 0.0,
                            planned_status="completed" if is_done else "planned",
                            is_completed=is_done,
                            planned_completion_date=due_mo,
                            completed_date=due_mo if is_done else None,
                            updated_by_faculty_id=fac.id if (is_done and fac) else None,
                            updated_by_name=fac.name if (is_done and fac) else None,
                            remarks="Synthetic baseline progress" if is_done else None,
                        )
                    )
        db.commit()


def list_syllabi(
    db: DBSession,
    workspace: str,
    actor: ActorPrincipal,
    department: Optional[str] = None,
    faculty_id: Optional[int] = None,
    batch_id: Optional[int] = None,
    course_id: Optional[int] = None,
) -> List[Dict[str, Any]]:
    ensure_demo_syllabi_seeded(db, workspace)
    q = db.query(Syllabus).filter(Syllabus.workspace == workspace)
    tier = role_tier(actor.role)
    if tier == "HOD" and actor.department:
        q = q.filter(Syllabus.department == actor.department)
    elif tier == "STUDENT" and actor.batch_id:
        q = q.filter(Syllabus.batch_id == actor.batch_id)
    elif tier == "STAFF" and actor.faculty_id:
        # Staff see their assigned subjects (either direct syllabus.faculty_id or FacultyCourse link)
        linked_cids = [fc.course_id for fc in db.query(FacultyCourse).filter(FacultyCourse.faculty_id == actor.faculty_id).all()]
        q = q.filter((Syllabus.faculty_id == actor.faculty_id) | (Syllabus.course_id.in_(linked_cids or [-1])))

    if department and department != "ALL":
        q = q.filter(Syllabus.department == department)
    if faculty_id:
        q = q.filter(Syllabus.faculty_id == faculty_id)
    if batch_id:
        q = q.filter(Syllabus.batch_id == batch_id)
    if course_id:
        q = q.filter(Syllabus.course_id == course_id)

    rows = q.order_by(Syllabus.department.asc(), Syllabus.id.asc()).all()
    return [serialize_syllabus(db, s, include_units=True) for s in rows]


def create_syllabus_record(db: DBSession, payload: Dict[str, Any], actor: ActorPrincipal, workspace: str) -> Dict[str, Any]:
    course = db.query(Course).filter(Course.id == payload["course_id"], Course.workspace == workspace).first()
    if not course:
        raise ValueError("Course not found in active workspace.")
    if role_tier(actor.role) == "HOD" and actor.department and course.department != actor.department:
        raise PermissionError(f"HOD scoped to '{actor.department}' cannot create syllabus for '{course.department}'.")

    syl = Syllabus(
        academic_year_id=payload.get("academic_year_id"),
        semester_id=payload.get("semester_id"),
        department=course.department,
        year_of_study=payload.get("year_of_study", 2),
        batch_id=payload.get("batch_id"),
        course_id=course.id,
        faculty_id=payload.get("faculty_id"),
        title=payload.get("title") or f"{course.course_code} — {course.name}",
        semester_start_date=payload.get("semester_start_date") or "2026-07-15",
        semester_end_date=payload.get("semester_end_date") or "2026-12-18",
        total_planned_hours=float(payload.get("total_planned_hours") or 40.0),
        workspace=workspace,
        is_synthetic=(workspace == "demo"),
    )
    db.add(syl)
    db.flush()

    for u_idx, u in enumerate(payload.get("units", []), start=1):
        unit = SyllabusUnit(
            syllabus_id=syl.id,
            unit_number=u.get("unit_number", u_idx),
            title=u["title"],
            planned_hours=float(u.get("planned_hours") or 8.0),
            planned_completion_date=u.get("planned_completion_date"),
        )
        db.add(unit)
        db.flush()
        for t in u.get("topics", []):
            db.add(
                SyllabusTopic(
                    unit_id=unit.id,
                    title=t["title"],
                    planned_hours=float(t.get("planned_hours") or 2.0),
                    planned_completion_date=t.get("planned_completion_date"),
                    planned_status="planned",
                    is_completed=False,
                )
            )
    record_audit(
        db,
        action="CREATE_SYLLABUS",
        entity_type="syllabus",
        entity_id=syl.id,
        actor=actor.full_name,
        summary=f"Created syllabus '{syl.title}' ({len(payload.get('units', []))} units)",
        workspace=workspace,
    )
    db.commit()
    db.refresh(syl)
    return serialize_syllabus(db, syl, include_units=True)


def update_topic_progress(
    db: DBSession,
    topic_id: int,
    is_completed: bool,
    hours_spent: float,
    completed_date: Optional[str],
    remarks: Optional[str],
    actor: ActorPrincipal,
    workspace: str,
) -> Dict[str, Any]:
    topic = db.query(SyllabusTopic).filter(SyllabusTopic.id == topic_id).first()
    if not topic:
        raise ValueError("Syllabus topic not found.")
    unit = topic.unit
    syl = unit.syllabus if unit else None
    if not syl or syl.workspace != workspace:
        raise ValueError("Syllabus not found in active workspace.")

    tier = role_tier(actor.role)
    if tier == "STUDENT":
        raise PermissionError("Students have read-only access and cannot modify syllabus progress.")
    if tier == "HOD" and actor.department and syl.department != actor.department:
        raise PermissionError(f"HOD scoped to '{actor.department}' cannot update '{syl.department}' syllabus.")
    if tier == "STAFF":
        if not actor.faculty_id:
            raise PermissionError("Staff account is not linked to a faculty profile.")
        assigned_fc = (
            db.query(FacultyCourse)
            .filter(FacultyCourse.faculty_id == actor.faculty_id, FacultyCourse.course_id == syl.course_id)
            .first()
        )
        if syl.faculty_id != actor.faculty_id and not assigned_fc:
            raise PermissionError("Staff can only update syllabus progress for their own assigned courses.")

    prev_done = topic.is_completed
    topic.is_completed = is_completed
    topic.planned_status = "completed" if is_completed else "in_progress"
    topic.hours_spent = float(hours_spent)
    topic.completed_date = (completed_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")) if is_completed else None
    topic.updated_by_faculty_id = actor.faculty_id
    topic.updated_by_name = actor.full_name
    topic.remarks = remarks
    topic.updated_at = utcnow()
    syl.updated_at = utcnow()

    db.add(
        SyllabusProgressLog(
            workspace=workspace,
            syllabus_id=syl.id,
            topic_id=topic.id,
            faculty_id=actor.faculty_id,
            actor_name=actor.full_name,
            previous_completed=prev_done,
            new_completed=is_completed,
            hours_logged=float(hours_spent),
            remarks=remarks,
        )
    )
    record_audit(
        db,
        action="UPDATE_SYLLABUS_PROGRESS",
        entity_type="syllabus_topic",
        entity_id=topic.id,
        actor=actor.full_name,
        summary=f"Marked '{topic.title}' completed={is_completed} ({hours_spent}h)",
        workspace=workspace,
    )
    db.commit()
    db.refresh(syl)
    return serialize_syllabus(db, syl, include_units=True)
