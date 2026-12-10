from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, role_tier
from app.models import (
    Allocation,
    Availability,
    Batch,
    Course,
    DAYS,
    Faculty,
    FacultyCourse,
    FacultyLeave,
    Notification,
    PERIODS,
    PERIOD_LABELS,
    Room,
    ScheduleException,
    SubstituteAllocation,
    Syllabus,
)
from app.services.calendar_service import get_effective_schedule_for_date
from app.services.syllabus_service import compute_syllabus_metrics, ensure_demo_syllabi_seeded
from app.services.timetable_service import get_active_version


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _date_range(start_str: str, end_str: str) -> List[str]:
    s_d = datetime.strptime(start_str, "%Y-%m-%d").date()
    e_d = datetime.strptime(end_str, "%Y-%m-%d").date()
    if e_d < s_d:
        raise ValueError("Leave end_date cannot precede start_date.")
    out: List[str] = []
    cur = s_d
    for _ in range(31):
        if cur > e_d:
            break
        out.append(cur.strftime("%Y-%m-%d"))
        cur += timedelta(days=1)
    return out


def _faculty_on_approved_leave(db: DBSession, faculty_id: int, date_str: str, period: int, workspace: str) -> bool:
    leaves = (
        db.query(FacultyLeave)
        .filter(
            FacultyLeave.workspace == workspace,
            FacultyLeave.faculty_id == faculty_id,
            FacultyLeave.status == "approved",
            FacultyLeave.start_date <= date_str,
            FacultyLeave.end_date >= date_str,
        )
        .all()
    )
    for lv in leaves:
        if lv.is_full_day or period in (lv.affected_periods_json or []):
            return True
    return False


def _qualification_reason(
    db: DBSession,
    candidate: Faculty,
    course: Course,
    assigned_course_ids: Set[int],
) -> Optional[Tuple[int, str]]:
    """
    Determine whether `candidate` is genuinely qualified for `course`.
    Returns (qualification_bonus, label) or None if NOT qualified.
    """
    if course.id in assigned_course_ids:
        return (40, "Course Assigned")

    if candidate.department != course.department:
        return None

    # Same-department specialization keyword match
    course_tokens = {
        w.lower()
        for w in (course.name + " " + course.course_code).replace("&", " ").replace("-", " ").split()
        if len(w) >= 3 and w.lower() not in {"and", "for", "the", "with", "lab", "laboratory"}
    }
    spec_tokens = {
        w.lower()
        for w in (candidate.specialization or "").replace("&", " ").replace(",", " ").split()
        if len(w) >= 3
    }
    overlap = course_tokens.intersection(spec_tokens)
    if overlap:
        return (22, f"Same Dept + Specialization Match ({', '.join(sorted(overlap)[:2])})")

    return None


def serialize_leave(db: DBSession, lv: FacultyLeave) -> Dict[str, Any]:
    fac = db.query(Faculty).filter(Faculty.id == lv.faculty_id).first()
    subs = db.query(SubstituteAllocation).filter(SubstituteAllocation.leave_id == lv.id).all()
    return {
        "id": lv.id,
        "workspace": lv.workspace,
        "faculty_id": lv.faculty_id,
        "faculty_name": fac.name if fac else None,
        "faculty_code": fac.faculty_code if fac else None,
        "department": lv.department,
        "start_date": lv.start_date,
        "end_date": lv.end_date,
        "is_full_day": lv.is_full_day,
        "affected_periods": lv.affected_periods_json or list(PERIODS),
        "reason": lv.reason,
        "attachment_name": lv.attachment_name,
        "is_emergency": lv.is_emergency,
        "status": lv.status,
        "reviewed_by": lv.reviewed_by,
        "review_notes": lv.review_notes,
        "reviewed_at": lv.reviewed_at.isoformat() if lv.reviewed_at else None,
        "created_at": lv.created_at.isoformat() if lv.created_at else None,
        "substitute_proposals_count": len(subs),
        "published_substitutes_count": sum(1 for s in subs if s.status == "published"),
    }


def serialize_substitute(db: DBSession, sub: SubstituteAllocation) -> Dict[str, Any]:
    course = db.query(Course).filter(Course.id == sub.course_id).first()
    batch = db.query(Batch).filter(Batch.id == sub.batch_id).first()
    room = db.query(Room).filter(Room.id == sub.room_id).first()
    orig = db.query(Faculty).filter(Faculty.id == sub.original_faculty_id).first()
    cand = db.query(Faculty).filter(Faculty.id == sub.substitute_faculty_id).first() if sub.substitute_faculty_id else None
    return {
        "id": sub.id,
        "leave_id": sub.leave_id,
        "session_id": sub.session_id,
        "date": sub.date,
        "day": sub.day,
        "day_name": DAYS[sub.day] if 0 <= sub.day < len(DAYS) else str(sub.day),
        "period": sub.period,
        "period_label": PERIOD_LABELS.get(sub.period, f"P{sub.period}"),
        "course_id": sub.course_id,
        "course_code": course.course_code if course else None,
        "course_name": course.name if course else None,
        "department": course.department if course else None,
        "batch_id": sub.batch_id,
        "batch_code": batch.batch_code if batch else None,
        "room_id": sub.room_id,
        "room_code": room.room_code if room else None,
        "room_name": room.name if room else None,
        "room_type": room.room_type if room else None,
        "original_faculty_id": sub.original_faculty_id,
        "original_faculty_name": orig.name if orig else None,
        "substitute_faculty_id": sub.substitute_faculty_id,
        "substitute_faculty_name": cand.name if cand else None,
        "syllabus_actual_pct": sub.syllabus_actual_pct,
        "syllabus_expected_pct": sub.syllabus_expected_pct,
        "syllabus_deficit_pct": sub.syllabus_deficit_pct,
        "urgency_score": sub.urgency_score,
        "candidates": sub.candidates_json or [],
        "explanation": sub.explanation,
        "validation_passed": sub.validation_passed,
        "status": sub.status,
        "approved_by": sub.approved_by,
        "published_at": sub.published_at.isoformat() if sub.published_at else None,
    }


def submit_leave_request(db: DBSession, payload: Dict[str, Any], actor: ActorPrincipal, workspace: str) -> Dict[str, Any]:
    tier = role_tier(actor.role)
    req_fid = payload.get("faculty_id")
    if tier == "STUDENT":
        raise PermissionError("Students cannot submit faculty leave requests.")
    if tier == "STAFF":
        if not actor.faculty_id:
            raise PermissionError("Staff account is not linked to a faculty profile.")
        if req_fid and req_fid != actor.faculty_id:
            raise PermissionError("Staff can only submit leave requests for their own profile.")
        fac_id = actor.faculty_id
    else:
        fac_id = req_fid or actor.faculty_id
    if not fac_id:
        raise ValueError("faculty_id is required.")

    fac = db.query(Faculty).filter(Faculty.id == fac_id, Faculty.workspace == workspace).first()
    if not fac:
        raise ValueError("Faculty record not found in active workspace.")
    if tier == "HOD" and actor.department and fac.department != actor.department:
        raise PermissionError(f"HOD scoped to '{actor.department}' cannot file leave for '{fac.department}'.")

    _date_range(payload["start_date"], payload["end_date"])

    lv = FacultyLeave(
        workspace=workspace,
        faculty_id=fac.id,
        department=fac.department,
        start_date=payload["start_date"],
        end_date=payload["end_date"],
        is_full_day=bool(payload.get("is_full_day", True)),
        affected_periods_json=list(payload.get("affected_periods") or PERIODS),
        reason=payload["reason"].strip(),
        attachment_name=payload.get("attachment_name"),
        is_emergency=bool(payload.get("is_emergency", False)),
        status="pending",
    )
    db.add(lv)
    db.flush()

    record_audit(
        db,
        action="LEAVE_SUBMITTED",
        entity_type="faculty_leave",
        entity_id=lv.id,
        actor=actor.full_name,
        summary=f"{fac.name} submitted leave ({lv.start_date}..{lv.end_date})",
        workspace=workspace,
    )
    db.add(
        Notification(
            workspace=workspace,
            target_role="hod",
            target_department=fac.department,
            priority="emergency" if lv.is_emergency else "normal",
            dedupe_key=f"leave_submit:{lv.id}",
            title=f"Leave Request — {fac.name} ({fac.department})",
            message=f"{lv.start_date} to {lv.end_date}: {lv.reason}",
            category="leave_submitted",
            deep_link="/leaves",
        )
    )
    db.commit()
    db.refresh(lv)
    return serialize_leave(db, lv)


def generate_substitute_proposals_for_leave(
    db: DBSession,
    leave: FacultyLeave,
    workspace: str,
) -> List[SubstituteAllocation]:
    ensure_demo_syllabi_seeded(db, workspace)
    active = get_active_version(db, workspace=workspace)
    if not active:
        return []

    # Remove stale pending proposals for this leave so re-generation stays idempotent
    db.query(SubstituteAllocation).filter(
        SubstituteAllocation.leave_id == leave.id, SubstituteAllocation.status == "proposed"
    ).delete()

    dates = _date_range(leave.start_date, leave.end_date)
    all_faculty = db.query(Faculty).filter(Faculty.workspace == workspace, Faculty.is_active == True).all()  # noqa: E712
    courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
    allocs = db.query(Allocation).filter(Allocation.version_id == active.id).all()

    # Pre-index timetable load & slots per faculty
    fac_busy_slots: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)
    fac_weekly_hours: Dict[int, int] = defaultdict(int)
    fac_daily_hours: Dict[Tuple[int, int], int] = defaultdict(int)
    for a in allocs:
        fac_busy_slots[a.faculty_id].add((a.day, a.period))
        fac_weekly_hours[a.faculty_id] += 1
        fac_daily_hours[(a.faculty_id, a.day)] += 1

    # Availability blocks per faculty
    avail_blocks: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)
    for av in db.query(Availability).filter(Availability.resource_type == "faculty", Availability.is_available == False).all():  # noqa: E712
        avail_blocks[av.resource_id].add((av.day, av.period))

    # Course qualifications per faculty
    fac_courses: Dict[int, Set[int]] = defaultdict(set)
    for link in db.query(FacultyCourse).all():
        fac_courses[link.faculty_id].add(link.course_id)

    # Track already-assigned substitute slots on each date so we never double-book a substitute!
    existing_date_subs: Dict[Tuple[int, str, int], bool] = {}
    for ex in db.query(ScheduleException).filter(ScheduleException.workspace == workspace, ScheduleException.new_faculty_id.isnot(None)).all():
        existing_date_subs[(ex.new_faculty_id, ex.date, ex.period)] = True

    created_subs: List[SubstituteAllocation] = []

    for d_str in dates:
        eff = get_effective_schedule_for_date(db, date_str=d_str, workspace=workspace, faculty_id=leave.faculty_id)
        if not eff["is_working_day"]:
            continue
        eff_day_idx = eff.get("effective_day_index")
        if eff_day_idx is None:
            continue

        for ses in eff.get("scheduled_sessions", []):
            p = ses["period"]
            if not leave.is_full_day and p not in (leave.affected_periods_json or []):
                continue
            if ses.get("faculty_id") != leave.faculty_id:
                continue

            course_id = ses["course_id"]
            batch_id = ses["batch_id"]
            course = courses.get(course_id)
            if not course:
                continue

            # Syllabus deficit calculation for this affected (course, batch)
            syl = (
                db.query(Syllabus)
                .filter(Syllabus.workspace == workspace, Syllabus.course_id == course_id, Syllabus.batch_id == batch_id)
                .first()
                or db.query(Syllabus).filter(Syllabus.workspace == workspace, Syllabus.course_id == course_id).first()
            )
            if syl:
                s_met = compute_syllabus_metrics(syl, ref_date=d_str)
                actual_pct = s_met["actual_completion_pct"]
                expected_pct = s_met["expected_completion_pct"]
                deficit_pct = s_met["deficit_pct"]
            else:
                actual_pct = 0.0
                expected_pct = 0.0
                deficit_pct = 0.0

            urgency_score = round(min(100.0, max(10.0, 45.0 + max(0.0, deficit_pct) * 1.5)), 1)

            candidates_ranked: List[Dict[str, Any]] = []
            for cand in all_faculty:
                if cand.id == leave.faculty_id:
                    continue
                qual = _qualification_reason(db, cand, course, fac_courses[cand.id])
                if not qual:
                    continue  # Strictly never select unqualified faculty!
                qual_bonus, qual_label = qual

                if (eff_day_idx, p) in fac_busy_slots.get(cand.id, set()):
                    continue
                if (eff_day_idx, p) in avail_blocks.get(cand.id, set()):
                    continue
                if existing_date_subs.get((cand.id, d_str, p)):
                    continue
                if _faculty_on_approved_leave(db, cand.id, d_str, p, workspace):
                    continue
                cur_load = fac_weekly_hours.get(cand.id, 0)
                if cur_load >= cand.max_workload:
                    continue

                headroom = max(0, cand.max_workload - cur_load)
                same_day_load = fac_daily_hours.get((cand.id, eff_day_idx), 0)
                fit_score = round(qual_bonus + (headroom * 3.5) - (same_day_load * 4.0), 1)

                candidates_ranked.append({
                    "faculty_id": cand.id,
                    "faculty_code": cand.faculty_code,
                    "faculty_name": cand.name,
                    "department": cand.department,
                    "qualification": qual_label,
                    "current_workload": cur_load,
                    "max_workload": cand.max_workload,
                    "headroom_hours": headroom,
                    "score": fit_score,
                })

            candidates_ranked.sort(key=lambda x: (-x["score"], x["current_workload"], x["faculty_name"]))
            best = candidates_ranked[0] if candidates_ranked else None
            if best:
                existing_date_subs[(best["faculty_id"], d_str, p)] = True
                fac_weekly_hours[best["faculty_id"]] += 1

            deficit_phrase = (
                f"{abs(deficit_pct):.1f} percentage points behind expected syllabus completion ({actual_pct:.1f}% vs {expected_pct:.1f}%)"
                if deficit_pct > 0
                else f"at {actual_pct:.1f}% vs {expected_pct:.1f}% expected syllabus completion"
            )
            explanation = (
                f"Urgency score {urgency_score}/100 — {course.course_code} ({ses['batch_code']}) is {deficit_phrase}. "
                f"{best['faculty_name']} is {best['qualification']}, genuinely free on {DAYS[eff_day_idx]} P{p}, "
                f"and within workload limits ({best['current_workload']}/{best['max_workload']}h)."
                if best
                else f"Urgency score {urgency_score}/100 — {course.course_code} ({ses['batch_code']}) is {deficit_phrase}, "
                     f"but no qualified free faculty without overload is available on {DAYS[eff_day_idx]} P{p}."
            )

            sub = SubstituteAllocation(
                workspace=workspace,
                leave_id=leave.id,
                session_id=ses["session_id"],
                date=d_str,
                day=eff_day_idx,
                period=p,
                course_id=course_id,
                batch_id=batch_id,
                room_id=ses["room_id"],
                original_faculty_id=leave.faculty_id,
                substitute_faculty_id=best["faculty_id"] if best else None,
                syllabus_actual_pct=actual_pct,
                syllabus_expected_pct=expected_pct,
                syllabus_deficit_pct=deficit_pct,
                urgency_score=urgency_score,
                candidates_json=candidates_ranked[:6],
                explanation=explanation,
                validation_passed=best is not None,
                status="proposed",
            )
            db.add(sub)
            created_subs.append(sub)

    # Sort generated results highest syllabus-deficit urgency first
    created_subs.sort(key=lambda s: -s.urgency_score)
    db.flush()
    return created_subs


def review_leave_request(
    db: DBSession,
    leave_id: int,
    approve: bool,
    review_notes: str,
    actor: ActorPrincipal,
    workspace: str,
) -> Dict[str, Any]:
    lv = db.query(FacultyLeave).filter(FacultyLeave.id == leave_id, FacultyLeave.workspace == workspace).first()
    if not lv:
        raise ValueError("Leave request not found.")
    if role_tier(actor.role) == "HOD" and actor.department and lv.department != actor.department:
        raise PermissionError(f"HOD scoped to '{actor.department}' cannot review leave for '{lv.department}'.")

    lv.status = "approved" if approve else "rejected"
    lv.reviewed_by = actor.full_name
    lv.review_notes = review_notes
    lv.reviewed_at = utcnow()
    db.flush()

    subs: List[SubstituteAllocation] = []
    if approve:
        subs = generate_substitute_proposals_for_leave(db, lv, workspace=workspace)

    fac = db.query(Faculty).filter(Faculty.id == lv.faculty_id).first()
    record_audit(
        db,
        action="LEAVE_APPROVED" if approve else "LEAVE_REJECTED",
        entity_type="faculty_leave",
        entity_id=lv.id,
        actor=actor.full_name,
        summary=f"{lv.status.upper()} leave for {fac.name if fac else lv.faculty_id} ({len(subs)} substitute proposal(s))",
        workspace=workspace,
    )
    db.add(
        Notification(
            workspace=workspace,
            target_role="faculty",
            target_department=lv.department,
            priority="emergency" if lv.is_emergency else "normal",
            dedupe_key=f"leave_decision:{lv.id}:{lv.status}",
            title=f"Leave {lv.status.title()} — {lv.start_date}..{lv.end_date}",
            message=f"Reviewed by {actor.full_name}. {len(subs)} syllabus-aware substitute proposal(s) generated." if approve else review_notes,
            category="leave_approved" if approve else "leave_rejected",
            deep_link="/leaves",
        )
    )
    db.commit()
    return {
        "leave": serialize_leave(db, lv),
        "proposals": [serialize_substitute(db, s) for s in subs],
    }


def decide_substitute_allocation(
    db: DBSession,
    sub_id: int,
    action: str,
    chosen_faculty_id: Optional[int],
    actor: ActorPrincipal,
    workspace: str,
) -> Dict[str, Any]:
    sub = db.query(SubstituteAllocation).filter(SubstituteAllocation.id == sub_id, SubstituteAllocation.workspace == workspace).first()
    if not sub:
        raise ValueError("Substitute proposal not found.")
    course = db.query(Course).filter(Course.id == sub.course_id).first()
    if role_tier(actor.role) == "HOD" and actor.department and course and course.department != actor.department:
        raise PermissionError(f"HOD scoped to '{actor.department}' cannot decide allocations for '{course.department}'.")

    if action == "reject":
        sub.status = "rejected"
        sub.approved_by = actor.full_name
        db.commit()
        return serialize_substitute(db, sub)

    target_fid = chosen_faculty_id or sub.substitute_faculty_id
    if not target_fid:
        raise ValueError("No valid substitute faculty selected.")

    # Verify chosen candidate is actually in the validated qualified candidate pool or passes live checks!
    cand_pool = {c["faculty_id"]: c for c in (sub.candidates_json or [])}
    if target_fid not in cand_pool:
        raise ValueError("Chosen faculty failed qualification, availability, or workload validation for this slot.")

    active = get_active_version(db, workspace=workspace)
    if not active:
        raise ValueError("No active timetable version exists to apply substitute schedule exception.")

    # Re-check live clash on date/period right before publishing
    busy_live = (
        db.query(Allocation)
        .filter(
            Allocation.version_id == active.id,
            Allocation.faculty_id == target_fid,
            Allocation.day == sub.day,
            Allocation.period == sub.period,
        )
        .first()
    )
    if busy_live:
        raise ValueError("Validation blocked publish: substitute faculty is already teaching in that period.")

    clash_exc = (
        db.query(ScheduleException)
        .filter(
            ScheduleException.workspace == workspace,
            ScheduleException.date == sub.date,
            ScheduleException.period == sub.period,
            ScheduleException.new_faculty_id == target_fid,
        )
        .first()
    )
    if clash_exc:
        raise ValueError("Validation blocked publish: substitute faculty is already covering another class in this slot.")

    sub.substitute_faculty_id = target_fid
    sub.validation_passed = True
    sub.status = "published"
    sub.approved_by = actor.full_name
    sub.published_at = utcnow()

    sub_fac = db.query(Faculty).filter(Faculty.id == target_fid).first()
    exc = ScheduleException(
        workspace=workspace,
        version_id=active.id,
        session_id=sub.session_id,
        date=sub.date,
        day=sub.day,
        period=sub.period,
        exception_type="substitute",
        original_faculty_id=sub.original_faculty_id,
        new_faculty_id=target_fid,
        original_room_id=sub.room_id,
        new_room_id=sub.room_id,
        reason=f"Substitute assigned ({cand_pool[target_fid]['qualification']} • Urgency {sub.urgency_score}/100)",
        source_ref=f"substitute:{sub.id}",
        created_by=actor.full_name,
    )
    db.add(exc)

    record_audit(
        db,
        action="SUBSTITUTE_PUBLISHED",
        entity_type="substitute_allocation",
        entity_id=sub.id,
        actor=actor.full_name,
        summary=f"Assigned {sub_fac.name if sub_fac else target_fid} to cover {course.course_code if course else sub.course_id} on {sub.date} P{sub.period}",
        workspace=workspace,
    )
    # Notify substitute faculty & affected student batch
    db.add(
        Notification(
            workspace=workspace,
            target_role="faculty",
            target_department=course.department if course else None,
            priority="emergency",
            dedupe_key=f"sub_fac:{sub.id}:{target_fid}",
            title=f"Substitute Assignment — {course.course_code if course else ''} ({sub.date} P{sub.period})",
            message=f"You have been assigned to cover {course.name if course else ''} for {sub_fac.name if sub_fac else ''}.",
            category="substitute_published",
            deep_link="/timetable",
        )
    )
    db.add(
        Notification(
            workspace=workspace,
            target_role="student",
            target_batch_id=sub.batch_id,
            target_department=course.department if course else None,
            priority="emergency",
            dedupe_key=f"sub_stu:{sub.id}:{sub.batch_id}",
            title=f"Timetable Update ({sub.date} P{sub.period})",
            message=f"{course.course_code if course else ''} will be handled by substitute faculty {sub_fac.name if sub_fac else ''}.",
            category="timetable_changed",
            deep_link="/timetable",
        )
    )
    db.commit()
    db.refresh(sub)
    return serialize_substitute(db, sub)
