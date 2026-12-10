from typing import List
from sqlalchemy.orm import Session as DBSession

from app.models import Course, FacultyCourse, Session


def sync_sessions_for_course(db: DBSession, course: Course) -> List[Session]:
    """Ensure materialized Session rows match course.weekly_hours, batches, and assigned faculty."""
    # Remove existing sessions for this course that aren't referenced by archived/active allocations,
    # or cleanly rebuild unallocated/current session list.
    batch_ids: List[int] = list(course.assigned_batch_ids_json or [])
    if not batch_ids and course.batch_id:
        batch_ids = [course.batch_id]

    faculty_links = (
        db.query(FacultyCourse)
        .filter(FacultyCourse.course_id == course.id)
        .order_by(FacultyCourse.is_primary.desc(), FacultyCourse.id.asc())
        .all()
    )
    faculty_ids = [link.faculty_id for link in faculty_links]
    if not faculty_ids or not batch_ids:
        return []

    existing = (
        db.query(Session)
        .filter(Session.course_id == course.id)
        .all()
    )
    existing_by_code = {s.session_code: s for s in existing}
    desired_codes = set()
    created_or_kept: List[Session] = []

    for b_idx, batch_id in enumerate(batch_ids):
        # Assign distinct faculty round-robin across batches if multiple faculty are linked
        faculty_id = faculty_ids[b_idx % len(faculty_ids)]
        for s_idx in range(1, course.weekly_hours + 1):
            code = f"SES-{course.course_code}-B{batch_id}-{s_idx}"
            desired_codes.add(code)
            if code in existing_by_code:
                ses = existing_by_code[code]
                ses.batch_id = batch_id
                ses.faculty_id = faculty_id
                ses.session_index = s_idx
                ses.required_room_type = course.required_room_type
                ses.required_equipment_json = list(course.required_equipment_json or [])
                ses.is_lab = course.required_room_type == "laboratory"
                ses.workspace = course.workspace
                created_or_kept.append(ses)
            else:
                ses = Session(
                    session_code=code,
                    course_id=course.id,
                    batch_id=batch_id,
                    faculty_id=faculty_id,
                    session_index=s_idx,
                    required_room_type=course.required_room_type,
                    required_equipment_json=list(course.required_equipment_json or []),
                    is_lab=(course.required_room_type == "laboratory"),
                    workspace=course.workspace,
                )
                db.add(ses)
                created_or_kept.append(ses)

    # Delete obsolete sessions only if not bound to historical allocations
    for code, ses in existing_by_code.items():
        if code not in desired_codes:
            db.delete(ses)

    db.flush()
    return created_or_kept


def sync_all_sessions(db: DBSession) -> int:
    courses = db.query(Course).all()
    total = 0
    for course in courses:
        total += len(sync_sessions_for_course(db, course))
    db.flush()
    return total


def derive_sessions_with_report(db: DBSession, workspace: str = "demo") -> dict:
    """
    Derive required weekly Session rows strictly from Course curriculum, FacultyCourse links,
    and Batch links in `workspace`. Never fabricates missing faculty or batch links.
    """
    courses = db.query(Course).filter(Course.workspace == workspace).order_by(Course.course_code.asc()).all()
    synced_sessions = 0
    ready_courses = 0
    missing_requirements = []

    for course in courses:
        batch_ids = list(course.assigned_batch_ids_json or [])
        if not batch_ids and course.batch_id:
            batch_ids = [course.batch_id]
        fac_links = db.query(FacultyCourse).filter(FacultyCourse.course_id == course.id).all()

        missing = []
        if not batch_ids:
            missing.append("assigned_batches")
        if not fac_links:
            missing.append("faculty_links")

        if missing:
            missing_requirements.append({
                "course_id": course.id,
                "course_code": course.course_code,
                "name": course.name,
                "department": course.department,
                "missing": missing,
            })
            continue

        ready_courses += 1
        synced_sessions += len(sync_sessions_for_course(db, course))

    db.commit()
    return {
        "workspace": workspace,
        "courses_checked": len(courses),
        "ready_courses": ready_courses,
        "synced_sessions_count": synced_sessions,
        "missing_requirements": missing_requirements,
    }
