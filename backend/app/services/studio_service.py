import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal
from app.models import (
    Allocation,
    Batch,
    Course,
    DAYS,
    Faculty,
    Notification,
    PERIODS,
    PERIOD_LABELS,
    Room,
    Session,
    TimetableDraft,
    TimetableVersion,
)
from app.services.snapshot_service import record_optimization_snapshot
from app.solver.scheduler import solve_timetable
from app.solver.validator import (
    build_availability_blocks,
    build_room_equipment_map,
    validate_allocations,
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _serialize_draft(db: DBSession, draft: TimetableDraft) -> Dict[str, Any]:
    return {
        "id": draft.id,
        "draft_uuid": draft.draft_uuid,
        "base_version_id": draft.base_version_id,
        "name": draft.name,
        "department_scope": draft.department_scope,
        "allocations": draft.allocations_json or [],
        "undo_stack_summary": draft.undo_stack_summary_json or [],
        "validation_passed": draft.validation_passed,
        "validation_errors": draft.validation_errors_json or [],
        "status": draft.status,
        "created_by": draft.created_by,
        "workspace": draft.workspace,
        "created_at": draft.created_at.isoformat() if draft.created_at else None,
        "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
    }


def _enrich_allocations(db: DBSession, raw_allocs: List[Dict[str, Any]], workspace: str) -> List[Dict[str, Any]]:
    sessions = {s.id: s for s in db.query(Session).filter(Session.workspace == workspace).all()}
    rooms = {r.id: r for r in db.query(Room).filter(Room.workspace == workspace).all()}
    batches = {b.id: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
    courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
    faculty = {f.id: f for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()}

    enriched = []
    for idx, item in enumerate(raw_allocs):
        sid = item["session_id"]
        rid = item["room_id"]
        day = item["day"]
        period = item["period"]
        ses = sessions.get(sid)
        room = rooms.get(rid)
        if not ses or not room:
            continue
        course = courses.get(ses.course_id)
        batch = batches.get(ses.batch_id)
        fac = faculty.get(ses.faculty_id)
        enriched.append({
            "id": item.get("id") or (idx + 1),
            "version_id": item.get("version_id") or 0,
            "session_id": sid,
            "session_code": ses.session_code,
            "course_id": ses.course_id,
            "course_code": course.course_code if course else None,
            "course_name": course.name if course else None,
            "department": course.department if course else None,
            "required_room_type": ses.required_room_type,
            "batch_id": ses.batch_id,
            "batch_code": batch.batch_code if batch else None,
            "batch_name": batch.name if batch else None,
            "batch_strength": batch.strength if batch else 0,
            "faculty_id": ses.faculty_id,
            "faculty_code": fac.faculty_code if fac else None,
            "faculty_name": fac.name if fac else None,
            "room_id": rid,
            "room_code": room.room_code,
            "room_name": room.name,
            "room_type": room.room_type,
            "room_capacity": room.capacity,
            "building": room.building,
            "day": day,
            "day_name": DAYS[day] if 0 <= day < len(DAYS) else str(day),
            "period": period,
            "period_label": PERIOD_LABELS.get(period, f"P{period}"),
            "is_changed": bool(item.get("is_changed", False)),
            "change_reason": item.get("change_reason"),
            "previous_room_id": item.get("previous_room_id"),
            "previous_room_name": item.get("previous_room_name"),
            "previous_day": item.get("previous_day"),
            "previous_day_name": item.get("previous_day_name"),
            "previous_period": item.get("previous_period"),
        })
    return enriched


def create_draft(
    db: DBSession,
    base_version_id: Optional[int],
    name: str,
    actor: ActorPrincipal,
    workspace: str,
) -> Dict[str, Any]:
    if base_version_id:
        base = (
            db.query(TimetableVersion)
            .filter(TimetableVersion.id == base_version_id, TimetableVersion.workspace == workspace)
            .first()
        )
    else:
        base = (
            db.query(TimetableVersion)
            .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
            .order_by(TimetableVersion.version_number.desc())
            .first()
        )
    if not base:
        raise ValueError("No base timetable version found in active workspace to start a Studio draft.")

    allocs = (
        db.query(Allocation)
        .filter(Allocation.version_id == base.id)
        .order_by(Allocation.day.asc(), Allocation.period.asc())
        .all()
    )
    raw = [
        {
            "session_id": a.session_id,
            "room_id": a.room_id,
            "day": a.day,
            "period": a.period,
            "is_changed": False,
        }
        for a in allocs
    ]
    val = validate_allocations(db, raw, workspace=workspace)
    dept_scope = actor.department if actor.role in ("hod", "department_coordinator") else None
    draft = TimetableDraft(
        draft_uuid=str(uuid.uuid4()),
        base_version_id=base.id,
        name=name.strip() or f"Studio Draft from v{base.version_number}",
        department_scope=dept_scope,
        allocations_json=_enrich_allocations(db, raw, workspace),
        undo_stack_summary_json=[f"Initialized from v{base.version_number}"],
        validation_passed=val.passed,
        validation_errors_json=val.errors,
        status="validated" if val.passed else "editing",
        created_by=actor.full_name,
        workspace=workspace,
    )
    db.add(draft)
    db.commit()
    db.refresh(draft)
    return _serialize_draft(db, draft)


def list_drafts(db: DBSession, workspace: str) -> List[Dict[str, Any]]:
    rows = (
        db.query(TimetableDraft)
        .filter(TimetableDraft.workspace == workspace, TimetableDraft.status != "discarded")
        .order_by(TimetableDraft.updated_at.desc())
        .limit(20)
        .all()
    )
    return [_serialize_draft(db, d) for d in rows]


def update_draft(
    db: DBSession,
    draft_uuid: str,
    allocations: List[Dict[str, Any]],
    undo_summary: Optional[List[str]],
    name: Optional[str],
    actor: ActorPrincipal,
    workspace: str,
) -> Dict[str, Any]:
    draft = (
        db.query(TimetableDraft)
        .filter(TimetableDraft.draft_uuid == draft_uuid, TimetableDraft.workspace == workspace)
        .first()
    )
    if not draft:
        raise ValueError("Studio draft not found in active workspace.")
    if draft.status == "published":
        raise ValueError("Published drafts are immutable. Start a new draft from the active timetable.")

    # Enforce HOD / Coordinator department isolation on modified sessions
    if actor.role in ("hod", "department_coordinator") and actor.department:
        prev_map = {a["session_id"]: (a["room_id"], a["day"], a["period"]) for a in (draft.allocations_json or [])}
        sessions = {s.id: s for s in db.query(Session).filter(Session.workspace == workspace).all()}
        courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
        for item in allocations:
            sid = item["session_id"]
            new_tup = (item["room_id"], item["day"], item["period"])
            if prev_map.get(sid) != new_tup:
                ses = sessions.get(sid)
                course = courses.get(ses.course_id) if ses else None
                if course and course.department != actor.department:
                    raise PermissionError(
                        f"{actor.role} scoped to '{actor.department}' cannot move session for '{course.department}'."
                    )

    compact = [
        {
            "session_id": a["session_id"],
            "room_id": a["room_id"],
            "day": a["day"],
            "period": a["period"],
            "is_changed": bool(a.get("is_changed", False)),
            "change_reason": a.get("change_reason"),
            "previous_room_id": a.get("previous_room_id"),
            "previous_room_name": a.get("previous_room_name"),
            "previous_day": a.get("previous_day"),
            "previous_day_name": a.get("previous_day_name"),
            "previous_period": a.get("previous_period"),
        }
        for a in allocations
    ]
    val = validate_allocations(db, compact, workspace=workspace)
    draft.allocations_json = _enrich_allocations(db, compact, workspace)
    if undo_summary is not None:
        draft.undo_stack_summary_json = undo_summary[-25:]
    if name:
        draft.name = name.strip()
    draft.validation_passed = val.passed
    draft.validation_errors_json = val.errors
    draft.status = "validated" if val.passed else "editing"
    draft.updated_at = utcnow()
    db.commit()
    db.refresh(draft)
    return _serialize_draft(db, draft)


def evaluate_move(
    db: DBSession,
    allocations: List[Dict[str, Any]],
    session_id: int,
    target_room_id: int,
    target_day: int,
    target_period: int,
    workspace: str,
    actor: Optional[ActorPrincipal] = None,
) -> Dict[str, Any]:
    ses = db.query(Session).filter(Session.id == session_id, Session.workspace == workspace).first()
    if not ses:
        raise ValueError("Session not found in active workspace.")

    course = db.query(Course).filter(Course.id == ses.course_id).first()
    batch = db.query(Batch).filter(Batch.id == ses.batch_id).first()
    fac = db.query(Faculty).filter(Faculty.id == ses.faculty_id).first()
    rooms = {r.id: r for r in db.query(Room).filter(Room.workspace == workspace).all()}
    target_room = rooms.get(target_room_id)
    if not target_room:
        raise ValueError("Target room not found in active workspace.")

    room_eq_map = build_room_equipment_map(db)
    faculty_blocks, room_blocks, blocked_rooms, blocked_faculty, _ = build_availability_blocks(db)

    # Build lookup of all OTHER allocations
    others = [a for a in allocations if a["session_id"] != session_id]
    room_busy: Dict[Tuple[int, int, int], Dict[str, Any]] = {}
    fac_busy: Dict[Tuple[int, int, int], Dict[str, Any]] = {}
    batch_busy: Dict[Tuple[int, int, int], Dict[str, Any]] = {}
    fac_day_periods: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    batch_day_periods: Dict[Tuple[int, int], List[int]] = defaultdict(list)

    all_sessions = {s.id: s for s in db.query(Session).filter(Session.workspace == workspace).all()}
    for a in others:
        o_ses = all_sessions.get(a["session_id"])
        if not o_ses:
            continue
        room_busy[(a["room_id"], a["day"], a["period"])] = a
        fac_busy[(o_ses.faculty_id, a["day"], a["period"])] = a
        batch_busy[(o_ses.batch_id, a["day"], a["period"])] = a
        fac_day_periods[(o_ses.faculty_id, a["day"])].append(a["period"])
        batch_day_periods[(o_ses.batch_id, a["day"])].append(a["period"])

    def _check_slot(rid: int, day: int, period: int) -> Tuple[List[str], List[str]]:
        conflicts: List[str] = []
        warnings: List[str] = []
        rm = rooms[rid]

        if actor and actor.role in ("hod", "department_coordinator") and actor.department:
            if course and course.department != actor.department:
                conflicts.append(
                    f"Department scope restricted: {actor.role} ({actor.department}) cannot modify {course.department} sessions."
                )

        if day < 0 or day >= len(DAYS) or period not in PERIODS:
            conflicts.append("Target day/period is outside the institutional teaching grid.")
            return conflicts, warnings

        if (rid, day, period) in room_busy:
            conflicts.append(f"Room double-booked: {rm.name} already hosts another class on {DAYS[day]} P{period}.")
        if (ses.faculty_id, day, period) in fac_busy:
            conflicts.append(
                f"Faculty double-booked: {fac.name if fac else ses.faculty_id} is teaching elsewhere on {DAYS[day]} P{period}."
            )
        if (ses.batch_id, day, period) in batch_busy:
            conflicts.append(
                f"Batch clash: {batch.batch_code if batch else ses.batch_id} has another session on {DAYS[day]} P{period}."
            )
        if batch and rm.capacity < batch.strength:
            conflicts.append(
                f"Capacity shortfall: {rm.name} seats {rm.capacity}, but {batch.batch_code} has {batch.strength} students."
            )
        if ses.required_room_type == "laboratory" and rm.room_type != "laboratory":
            conflicts.append(f"Lab required: {ses.session_code} needs a laboratory, not {rm.room_type} ({rm.name}).")
        elif ses.required_room_type == "classroom" and rm.room_type == "laboratory":
            conflicts.append(f"Room type mismatch: theory session {ses.session_code} cannot occupy laboratory {rm.name}.")

        req_eq = set(ses.required_equipment_json or [])
        missing_eq = req_eq - room_eq_map.get(rid, set())
        if missing_eq:
            conflicts.append(f"Missing equipment in {rm.name}: {', '.join(sorted(missing_eq))}.")

        if ses.faculty_id in blocked_faculty or (day, period) in faculty_blocks.get(ses.faculty_id, set()):
            conflicts.append(f"Faculty unavailable: {fac.name if fac else ses.faculty_id} blocked on {DAYS[day]} P{period}.")
        if rid in blocked_rooms or not rm.is_available or (day, period) in room_blocks.get(rid, set()):
            conflicts.append(f"Room unavailable: {rm.name} is offline or blocked on {DAYS[day]} P{period}.")

        # Soft warnings if hard constraints pass
        f_periods = sorted(fac_day_periods[(ses.faculty_id, day)] + [period])
        streak = 1
        for i in range(1, len(f_periods)):
            if f_periods[i] == f_periods[i - 1] + 1:
                streak += 1
                if streak > 2:
                    warnings.append(f"Creates 3+ consecutive teaching periods for {fac.name if fac else 'faculty'}.")
                    break
            else:
                streak = 1

        if batch and rm.capacity - batch.strength >= 24:
            warnings.append(f"Low seat density: {rm.capacity - batch.strength} unused seats in {rm.name}.")

        return conflicts, warnings

    conflicts, warnings = _check_slot(target_room_id, target_day, target_period)
    status = "conflict" if conflicts else ("warning" if warnings else "valid")

    # Find top-5 ranked alternative valid slots when conflicts or warnings exist
    alternatives: List[Dict[str, Any]] = []
    if status != "valid":
        candidates: List[Tuple[int, Dict[str, Any]]] = []
        for rm in rooms.values():
            if not rm.is_available or rm.id in blocked_rooms:
                continue
            for d in range(len(DAYS)):
                for p in PERIODS:
                    if rm.id == target_room_id and d == target_day and p == target_period:
                        continue
                    c_err, c_warn = _check_slot(rm.id, d, p)
                    if c_err:
                        continue
                    waste = max(0, rm.capacity - (batch.strength if batch else 0))
                    dist = abs(d - target_day) * 10 + abs(p - target_period)
                    same_room_bonus = 0 if rm.id == target_room_id else 8
                    score = dist + same_room_bonus + (waste // 4) + (len(c_warn) * 12)
                    reason_parts = []
                    if rm.id == target_room_id:
                        reason_parts.append("Preserves target room")
                    elif d == target_day and p == target_period:
                        reason_parts.append("Preserves requested time slot")
                    else:
                        reason_parts.append("Nearest conflict-free slot")
                    if batch:
                        reason_parts.append(f"{batch.strength}/{rm.capacity} seats")
                    if not c_warn:
                        reason_parts.append("Zero soft warnings")
                    candidates.append((
                        score,
                        {
                            "room_id": rm.id,
                            "room_code": rm.room_code,
                            "room_name": rm.name,
                            "building": rm.building,
                            "capacity": rm.capacity,
                            "day": d,
                            "day_name": DAYS[d],
                            "period": p,
                            "period_label": PERIOD_LABELS.get(p, f"P{p}"),
                            "warnings": c_warn,
                            "penalty_score": score,
                            "reason": " • ".join(reason_parts),
                        },
                    ))
        candidates.sort(key=lambda pair: (pair[0], pair[1]["day"], pair[1]["period"]))
        alternatives = [item for _, item in candidates[:6]]

    return {
        "session_id": session_id,
        "session_code": ses.session_code,
        "status": status,
        "can_apply": len(conflicts) == 0,
        "conflicts": conflicts,
        "warnings": warnings,
        "alternatives": alternatives,
    }


def repair_draft_with_cpsat(
    db: DBSession,
    allocations: List[Dict[str, Any]],
    focus_session_id: Optional[int],
    workspace: str,
) -> Dict[str, Any]:
    baseline: Dict[int, Tuple[int, int, int]] = {}
    for a in allocations:
        sid = a["session_id"]
        if focus_session_id is not None and sid == focus_session_id:
            continue
        baseline[sid] = (a["room_id"], a["day"], a["period"])

    solve_out = solve_timetable(
        db,
        baseline_allocations=baseline,
        workspace=workspace,
        timeout_seconds=12,
    )
    is_valid = (
        solve_out.solver_status in ("OPTIMAL", "FEASIBLE")
        and solve_out.validation is not None
        and solve_out.validation.passed
    )
    enriched = _enrich_allocations(db, solve_out.allocations, workspace) if is_valid else []
    changed = [a for a in enriched if a.get("is_changed")]
    return {
        "solver_status": solve_out.solver_status,
        "solve_time_ms": solve_out.solve_time_ms,
        "validation_passed": bool(solve_out.validation and solve_out.validation.passed),
        "validation_errors": solve_out.validation.errors if solve_out.validation else [],
        "changed_count": len(changed),
        "allocations": enriched,
        "explanation": solve_out.explanation,
    }


def publish_draft(
    db: DBSession,
    draft_uuid: str,
    actor: ActorPrincipal,
    workspace: str,
) -> Dict[str, Any]:
    draft = (
        db.query(TimetableDraft)
        .filter(TimetableDraft.draft_uuid == draft_uuid, TimetableDraft.workspace == workspace)
        .first()
    )
    if not draft:
        raise ValueError("Studio draft not found.")

    raw = [
        {
            "session_id": a["session_id"],
            "room_id": a["room_id"],
            "day": a["day"],
            "period": a["period"],
            "is_changed": bool(a.get("is_changed", False)),
            "change_reason": a.get("change_reason"),
            "previous_room_id": a.get("previous_room_id"),
            "previous_day": a.get("previous_day"),
            "previous_period": a.get("previous_period"),
        }
        for a in (draft.allocations_json or [])
    ]
    val = validate_allocations(db, raw, workspace=workspace)
    if not val.passed:
        draft.validation_passed = False
        draft.validation_errors_json = val.errors
        db.commit()
        raise ValueError(f"Cannot publish draft with {val.hard_violations} hard constraint violation(s): {val.errors[0]}")

    prev_actives = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
        .all()
    )
    for pv in prev_actives:
        pv.is_active = False
        if pv.status == "active":
            pv.status = "archived"

    max_v = db.query(func.max(TimetableVersion.version_number)).scalar() or 0
    sessions = {s.id: s for s in db.query(Session).filter(Session.workspace == workspace).all()}

    new_ver = TimetableVersion(
        version_number=max_v + 1,
        label=draft.name,
        status="active",
        solver_status="FEASIBLE",
        objective_score=float(val.metrics.get("faculty_idle_gaps", 0) * 10 + val.metrics.get("room_changes", 0) * 6),
        solve_time_ms=0,
        allocated_count=len(raw),
        unallocated_count=0,
        hard_violations=0,
        soft_penalty=float(val.metrics.get("faculty_idle_gaps", 0) * 10),
        validation_passed=True,
        validation_errors_json=[],
        explanation_json={
            "mode": "studio_publish",
            "summary": f"Published validated Studio draft '{draft.name}' with 0 hard constraint violations.",
            "soft_metrics": val.metrics,
            "undo_history": draft.undo_stack_summary_json or [],
        },
        weights_json={},
        parent_version_id=draft.base_version_id,
        created_by=draft.created_by,
        approved_by=actor.full_name,
        edit_notes=f"Published from Studio draft {draft.draft_uuid}",
        is_active=True,
        workspace=workspace,
        activated_at=utcnow(),
    )
    db.add(new_ver)
    db.flush()

    for item in raw:
        ses = sessions.get(item["session_id"])
        if not ses:
            continue
        db.add(
            Allocation(
                version_id=new_ver.id,
                session_id=ses.id,
                course_id=ses.course_id,
                batch_id=ses.batch_id,
                faculty_id=ses.faculty_id,
                room_id=item["room_id"],
                day=item["day"],
                period=item["period"],
                is_changed=item.get("is_changed", False),
                change_reason=item.get("change_reason") or "Studio edit",
                previous_room_id=item.get("previous_room_id"),
                previous_day=item.get("previous_day"),
                previous_period=item.get("previous_period"),
            )
        )

    draft.status = "published"
    draft.validation_passed = True
    draft.validation_errors_json = []
    draft.updated_at = utcnow()
    db.flush()

    record_optimization_snapshot(db, new_ver, trigger_type="studio_publish")
    record_audit(
        db,
        action="STUDIO_DRAFT_PUBLISH",
        entity_type="timetable_version",
        entity_id=new_ver.id,
        actor=actor.full_name,
        summary=f"Published Studio draft '{draft.name}' as v{new_ver.version_number}",
        workspace=workspace,
    )
    db.add(
        Notification(
            workspace=workspace,
            title=f"Timetable v{new_ver.version_number} Published via Studio",
            message=f"{actor.full_name} published '{draft.name}' ({len(raw)} validated sessions).",
            category="scheduler",
            deep_link="/timetable",
        )
    )
    db.commit()
    return {
        "published": True,
        "version_id": new_ver.id,
        "version_number": new_ver.version_number,
        "label": new_ver.label,
        "draft_uuid": draft.draft_uuid,
    }
