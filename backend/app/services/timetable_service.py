from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.models import (
    Allocation,
    Batch,
    Course,
    DAYS,
    Disruption,
    Faculty,
    Notification,
    OptimizationMetricSnapshot,
    PERIOD_LABELS,
    Room,
    RoomEquipment,
    Session,
    TimetableVersion,
)
from app.schemas import (
    DisruptionCreate,
    GenerateRequest,
    RescheduleRequest,
    SolverWeights,
)
from app.services.snapshot_service import record_optimization_snapshot
from app.solver.scheduler import solve_timetable
from app.solver.validator import validate_allocations


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _next_version_number(db: DBSession) -> int:
    max_v = db.query(func.max(TimetableVersion.version_number)).scalar()
    return (max_v or 0) + 1


def get_active_version(db: DBSession, workspace: str = "demo") -> Optional[TimetableVersion]:
    return (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
        .order_by(TimetableVersion.version_number.desc())
        .first()
    )


def serialize_allocation(alloc: Allocation, room_map: Dict[int, Room]) -> Dict[str, Any]:
    prev_room = room_map.get(alloc.previous_room_id) if alloc.previous_room_id else None
    return {
        "id": alloc.id,
        "version_id": alloc.version_id,
        "session_id": alloc.session_id,
        "session_code": alloc.session.session_code if alloc.session else None,
        "course_id": alloc.course_id,
        "course_code": alloc.course.course_code if alloc.course else None,
        "course_name": alloc.course.name if alloc.course else None,
        "department": alloc.course.department if alloc.course else None,
        "required_room_type": alloc.session.required_room_type if alloc.session else "classroom",
        "batch_id": alloc.batch_id,
        "batch_code": alloc.batch.batch_code if alloc.batch else None,
        "batch_name": alloc.batch.name if alloc.batch else None,
        "batch_strength": alloc.batch.strength if alloc.batch else 0,
        "faculty_id": alloc.faculty_id,
        "faculty_code": alloc.faculty.faculty_code if alloc.faculty else None,
        "faculty_name": alloc.faculty.name if alloc.faculty else None,
        "room_id": alloc.room_id,
        "room_code": alloc.room.room_code if alloc.room else None,
        "room_name": alloc.room.name if alloc.room else None,
        "room_type": alloc.room.room_type if alloc.room else None,
        "room_capacity": alloc.room.capacity if alloc.room else 0,
        "building": alloc.room.building if alloc.room else None,
        "day": alloc.day,
        "day_name": DAYS[alloc.day] if 0 <= alloc.day < len(DAYS) else str(alloc.day),
        "period": alloc.period,
        "period_label": PERIOD_LABELS.get(alloc.period, f"P{alloc.period}"),
        "is_changed": alloc.is_changed,
        "change_reason": alloc.change_reason,
        "previous_room_id": alloc.previous_room_id,
        "previous_room_name": prev_room.name if prev_room else None,
        "previous_day": alloc.previous_day,
        "previous_day_name": DAYS[alloc.previous_day] if alloc.previous_day is not None and 0 <= alloc.previous_day < len(DAYS) else None,
        "previous_period": alloc.previous_period,
    }


def serialize_version(db: DBSession, version: TimetableVersion, include_allocations: bool = True) -> Dict[str, Any]:
    data = {
        "id": version.id,
        "version_number": version.version_number,
        "label": version.label,
        "status": version.status,
        "solver_status": version.solver_status,
        "objective_score": version.objective_score,
        "solve_time_ms": version.solve_time_ms,
        "allocated_count": version.allocated_count,
        "unallocated_count": version.unallocated_count,
        "hard_violations": version.hard_violations,
        "soft_penalty": version.soft_penalty,
        "validation_passed": version.validation_passed,
        "validation_errors": version.validation_errors_json or [],
        "explanation": version.explanation_json or {},
        "weights": version.weights_json or {},
        "parent_version_id": version.parent_version_id,
        "is_active": version.is_active,
        "created_at": version.created_at.isoformat() if version.created_at else None,
        "activated_at": version.activated_at.isoformat() if version.activated_at else None,
    }
    if include_allocations:
        room_map = {r.id: r for r in db.query(Room).all()}
        allocs = (
            db.query(Allocation)
            .filter(Allocation.version_id == version.id)
            .order_by(Allocation.day.asc(), Allocation.period.asc(), Allocation.room_id.asc())
            .all()
        )
        data["allocations"] = [serialize_allocation(a, room_map) for a in allocs]
    return data


def _persist_version_from_solve(
    db: DBSession,
    label: str,
    solve_out,
    weights: SolverWeights,
    activate: bool,
    parent_version_id: Optional[int] = None,
    status_override: Optional[str] = None,
    workspace: str = "demo",
) -> TimetableVersion:
    is_valid_solve = (
        solve_out.solver_status in ("OPTIMAL", "FEASIBLE")
        and solve_out.validation is not None
        and solve_out.validation.passed
    )
    can_activate = activate and is_valid_solve

    if status_override:
        status = status_override
    elif not is_valid_solve:
        status = "failed"
    elif can_activate:
        status = "active"
    else:
        status = "validated"

    if can_activate:
        # Archive previous active versions strictly within active workspace
        prev_actives = (
            db.query(TimetableVersion)
            .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
            .all()
        )
        for pv in prev_actives:
            pv.is_active = False
            if pv.status == "active":
                pv.status = "archived"

    v = TimetableVersion(
        version_number=_next_version_number(db),
        label=label,
        status=status,
        solver_status=solve_out.solver_status,
        objective_score=solve_out.objective_score,
        solve_time_ms=solve_out.solve_time_ms,
        allocated_count=solve_out.allocated_count,
        unallocated_count=solve_out.unallocated_count,
        hard_violations=solve_out.validation.hard_violations if solve_out.validation else 0,
        soft_penalty=solve_out.objective_score or 0.0,
        validation_passed=bool(solve_out.validation and solve_out.validation.passed),
        validation_errors_json=solve_out.validation.errors if solve_out.validation else [],
        explanation_json=solve_out.explanation,
        weights_json=weights.model_dump(),
        parent_version_id=parent_version_id,
        workspace=workspace,
        is_active=can_activate,
        activated_at=utcnow() if can_activate else None,
    )
    db.add(v)
    db.flush()

    if is_valid_solve:
        for item in solve_out.allocations:
            db.add(
                Allocation(
                    version_id=v.id,
                    session_id=item["session_id"],
                    course_id=item["course_id"],
                    batch_id=item["batch_id"],
                    faculty_id=item["faculty_id"],
                    room_id=item["room_id"],
                    day=item["day"],
                    period=item["period"],
                    is_changed=item.get("is_changed", False),
                    change_reason=item.get("change_reason"),
                    previous_room_id=item.get("previous_room_id"),
                    previous_day=item.get("previous_day"),
                    previous_period=item.get("previous_period"),
                )
            )
    db.flush()
    record_optimization_snapshot(
        db,
        v,
        trigger_type="reschedule" if parent_version_id and status_override == "proposed" else "generate",
    )
    return v


def generate_timetable(
    db: DBSession, req: GenerateRequest, actor: str = "Administrator", workspace: str = "demo"
) -> Dict[str, Any]:
    active = get_active_version(db, workspace=workspace)
    baseline = None
    if getattr(req, "scope_department", None) and active:
        baseline = {
            a.session_id: (a.room_id, a.day, a.period)
            for a in db.query(Allocation).filter(Allocation.version_id == active.id).all()
        }
    solve_out = solve_timetable(
        db,
        weights=req.weights,
        timeout_seconds=req.timeout_seconds,
        baseline_allocations=baseline,
        workspace=workspace,
        blocked_periods=getattr(req, "blocked_periods", None),
        academic_year_id=getattr(req, "academic_year_id", None),
        semester_id=getattr(req, "semester_id", None),
        scope_department=getattr(req, "scope_department", None),
    )

    version = _persist_version_from_solve(
        db,
        label=req.label,
        solve_out=solve_out,
        weights=req.weights,
        activate=req.activate_if_valid,
        parent_version_id=active.id if active else None,
        workspace=workspace,
    )
    version.academic_year_id = getattr(req, "academic_year_id", None)
    version.semester_id = getattr(req, "semester_id", None)
    version.created_by = actor

    record_audit(
        db,
        action="GENERATE_TIMETABLE",
        entity_type="timetable_version",
        entity_id=version.id,
        actor=actor,
        summary=(
            f"Generated Timetable v{version.version_number} ({version.solver_status}) — "
            f"{version.allocated_count} allocated, {version.hard_violations} violations"
        ),
        details={
            "solver_status": version.solver_status,
            "solve_time_ms": version.solve_time_ms,
            "validation_passed": version.validation_passed,
            "activated": version.is_active,
        },
        workspace=workspace,
    )
    if version.is_active and version.validation_passed:
        db.add(
            Notification(
                workspace=workspace,
                target_role=None,
                title=f"Timetable v{version.version_number} Activated ({version.solver_status})",
                message=f"{version.allocated_count} weekly sessions published with 0 hard-constraint violations.",
                category="timetable_activated",
                deep_link="/timetable",
            )
        )
    db.commit()
    return serialize_version(db, version, include_allocations=True)


def validate_version(db: DBSession, version_id: Optional[int] = None, workspace: str = "demo") -> Dict[str, Any]:
    version = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.id == version_id, TimetableVersion.workspace == workspace)
        .first()
        if version_id is not None
        else get_active_version(db, workspace=workspace)
    )
    if not version:
        return {"found": False, "passed": False, "hard_violations": 0, "errors": ["No timetable version found."]}

    allocs = db.query(Allocation).filter(Allocation.version_id == version.id).all()
    payload = [
        {"session_id": a.session_id, "room_id": a.room_id, "day": a.day, "period": a.period}
        for a in allocs
    ]
    res = validate_allocations(db, payload, workspace=workspace)
    version.hard_violations = res.hard_violations
    version.validation_passed = res.passed
    version.validation_errors_json = res.errors
    db.commit()

    return {
        "found": True,
        "version_id": version.id,
        "version_number": version.version_number,
        "solver_status": version.solver_status,
        "passed": res.passed,
        "hard_violations": res.hard_violations,
        "errors": res.errors,
        "metrics": res.metrics,
    }


def _find_affected_allocations(db: DBSession, active_version: Optional[TimetableVersion], disruption: Disruption) -> List[Allocation]:
    if not active_version:
        return []
    periods = set(disruption.affected_periods_json or [1, 2, 3, 4, 5, 6, 7, 8])
    allocs = db.query(Allocation).filter(Allocation.version_id == active_version.id).all()
    affected: List[Allocation] = []
    for a in allocs:
        if not (disruption.start_day <= a.day <= disruption.end_day and a.period in periods):
            continue
        if disruption.resource_type == "room" and a.room_id == disruption.resource_id:
            affected.append(a)
        elif disruption.resource_type == "faculty" and a.faculty_id == disruption.resource_id:
            affected.append(a)
    return affected


def create_disruption_record(
    db: DBSession, req: DisruptionCreate, actor: str = "Administrator", workspace: str = "demo"
) -> Dict[str, Any]:
    resource_label = f"{req.resource_type}#{req.resource_id}"
    if req.resource_type == "room":
        room = db.query(Room).filter(Room.id == req.resource_id, Room.workspace == workspace).first()
        if not room:
            raise ValueError(f"Room ID {req.resource_id} not found in {workspace} workspace.")
        resource_label = f"{room.name} ({room.room_code})"
        # If disruption spans whole week, also reflect offline state on room entity
        if req.start_day == 0 and req.end_day == 4 and len(req.affected_periods) >= 8:
            room.is_available = False
            room.unavailable_reason = req.reason
    elif req.resource_type == "faculty":
        fac = db.query(Faculty).filter(Faculty.id == req.resource_id, Faculty.workspace == workspace).first()
        if not fac:
            raise ValueError(f"Faculty ID {req.resource_id} not found in {workspace} workspace.")
        resource_label = f"{fac.name} ({fac.faculty_code})"
        if req.start_day == 0 and req.end_day == 4 and len(req.affected_periods) >= 8:
            fac.is_active = False

    title = req.title or f"{req.disruption_type.replace('_', ' ').title()}: {resource_label}"
    disruption = Disruption(
        title=title,
        disruption_type=req.disruption_type,
        resource_type=req.resource_type,
        resource_id=req.resource_id,
        resource_label=resource_label,
        reason=req.reason,
        severity=req.severity,
        start_day=req.start_day,
        end_day=req.end_day,
        affected_periods_json=req.affected_periods,
        status="open",
        workspace=workspace,
    )
    db.add(disruption)
    db.flush()

    active = get_active_version(db, workspace=workspace)
    affected = _find_affected_allocations(db, active, disruption)
    disruption.affected_sessions_count = len(affected)

    record_audit(
        db,
        action="CREATE_DISRUPTION",
        entity_type="disruption",
        entity_id=disruption.id,
        actor=actor,
        summary=f"Logged disruption '{disruption.title}' impacting {len(affected)} active session(s)",
        details={
            "resource_type": disruption.resource_type,
            "resource_id": disruption.resource_id,
            "reason": disruption.reason,
            "affected_sessions_count": len(affected),
        },
        workspace=workspace,
    )
    db.commit()
    return serialize_disruption(db, disruption)


def serialize_disruption(db: DBSession, d: Disruption) -> Dict[str, Any]:
    active = get_active_version(db, workspace=d.workspace)
    affected_allocs = _find_affected_allocations(db, active, d)
    room_map = {r.id: r for r in db.query(Room).filter(Room.workspace == d.workspace).all()}
    return {
        "id": d.id,
        "title": d.title,
        "disruption_type": d.disruption_type,
        "resource_type": d.resource_type,
        "resource_id": d.resource_id,
        "resource_label": d.resource_label,
        "reason": d.reason,
        "severity": d.severity,
        "start_day": d.start_day,
        "end_day": d.end_day,
        "affected_periods": d.affected_periods_json or [],
        "affected_sessions_count": d.affected_sessions_count,
        "affected_sessions": [serialize_allocation(a, room_map) for a in affected_allocs],
        "status": d.status,
        "proposed_version_id": d.proposed_version_id,
        "resolved_version_id": d.resolved_version_id,
        "created_at": d.created_at.isoformat() if d.created_at else None,
        "resolved_at": d.resolved_at.isoformat() if d.resolved_at else None,
    }


def execute_emergency_reschedule(
    db: DBSession, req: RescheduleRequest, actor: str = "Administrator", workspace: str = "demo"
) -> Dict[str, Any]:
    active = get_active_version(db, workspace=workspace)
    if not active:
        raise ValueError("No active timetable exists. Generate an initial timetable before emergency rescheduling.")

    disruption: Optional[Disruption] = None
    if req.disruption_id:
        disruption = (
            db.query(Disruption)
            .filter(Disruption.id == req.disruption_id, Disruption.workspace == workspace)
            .first()
        )
        if not disruption:
            raise ValueError(f"Disruption ID {req.disruption_id} not found in {workspace} workspace.")
    elif req.disruption:
        created = create_disruption_record(db, req.disruption, actor=actor, workspace=workspace)
        disruption = db.query(Disruption).filter(Disruption.id == created["id"]).first()
    else:
        open_disruptions = (
            db.query(Disruption)
            .filter(Disruption.workspace == workspace, Disruption.status.in_(["open", "proposed"]))
            .all()
        )
        if not open_disruptions:
            raise ValueError("No open disruption provided or active in database.")
        disruption = open_disruptions[-1]

    baseline_allocs = db.query(Allocation).filter(Allocation.version_id == active.id).all()
    baseline_map: Dict[int, Tuple[int, int, int]] = {
        a.session_id: (a.room_id, a.day, a.period) for a in baseline_allocs
    }

    active_disruptions = (
        db.query(Disruption)
        .filter(Disruption.workspace == workspace, Disruption.status.in_(["open", "proposed"]))
        .all()
    )
    if disruption and disruption not in active_disruptions:
        active_disruptions.append(disruption)

    solve_out = solve_timetable(
        db,
        weights=req.weights,
        timeout_seconds=req.timeout_seconds,
        baseline_allocations=baseline_map,
        disruptions=active_disruptions,
        workspace=workspace,
    )

    is_valid_solve = (
        solve_out.solver_status in ("OPTIMAL", "FEASIBLE")
        and solve_out.validation is not None
        and solve_out.validation.passed
    )

    label = f"Emergency Reschedule — {disruption.resource_label}"
    proposed_version = _persist_version_from_solve(
        db,
        label=label,
        solve_out=solve_out,
        weights=req.weights,
        activate=(req.auto_approve and is_valid_solve),
        parent_version_id=active.id,
        status_override=(
            "failed"
            if not is_valid_solve
            else ("active" if req.auto_approve else "draft")
        ),
        workspace=workspace,
    )

    if is_valid_solve:
        disruption.proposed_version_id = proposed_version.id
        if req.auto_approve:
            disruption.status = "resolved"
            disruption.resolved_version_id = proposed_version.id
            disruption.resolved_at = utcnow()
        else:
            disruption.status = "proposed"
    else:
        disruption.status = "failed"
        disruption.proposed_version_id = proposed_version.id

    record_audit(
        db,
        action="EMERGENCY_RESCHEDULE" if is_valid_solve else "EMERGENCY_RESCHEDULE_FAILED",
        entity_type="timetable_version",
        entity_id=proposed_version.id,
        actor=actor,
        summary=(
            f"Emergency reschedule for '{disruption.title}' -> v{proposed_version.version_number} "
            f"({proposed_version.solver_status}, changed={solve_out.explanation.get('changed_sessions_count', 0)})"
            if is_valid_solve
            else f"Emergency reschedule FAILED ({proposed_version.solver_status}) — active timetable v{active.version_number} preserved safely"
        ),
        details={
            "disruption_id": disruption.id,
            "baseline_version_id": active.id,
            "proposed_version_id": proposed_version.id,
            "solver_status": proposed_version.solver_status,
            "active_preserved": True,
        },
        workspace=workspace,
    )
    db.commit()

    room_map = {r.id: r for r in db.query(Room).filter(Room.workspace == workspace).all()}
    proposed_data = serialize_version(db, proposed_version, include_allocations=True)
    changed_allocs = [a for a in proposed_data.get("allocations", []) if a["is_changed"]]
    affected_before = _find_affected_allocations(db, active, disruption)

    return {
        "success": is_valid_solve,
        "active_preserved": True,
        "baseline_version": serialize_version(db, active, include_allocations=False),
        "proposed_version": proposed_data,
        "disruption": serialize_disruption(db, disruption),
        "before_affected": [serialize_allocation(a, room_map) for a in affected_before],
        "after_changed": changed_allocs,
        "changed_count": len(changed_allocs),
        "preserved_count": max(0, proposed_version.allocated_count - len(changed_allocs)),
    }


def approve_version(
    db: DBSession,
    version_id: int,
    disruption_id: Optional[int] = None,
    actor: str = "Administrator",
    workspace: str = "demo",
) -> Dict[str, Any]:
    target = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.id == version_id, TimetableVersion.workspace == workspace)
        .first()
    )
    if not target:
        raise ValueError(f"Timetable version {version_id} not found in {workspace} workspace.")
    if target.solver_status not in ("OPTIMAL", "FEASIBLE") or not target.validation_passed:
        raise ValueError("Cannot activate an unvalidated or infeasible timetable version.")

    # Re-validate right before activation
    allocs = db.query(Allocation).filter(Allocation.version_id == target.id).all()
    payload = [{"session_id": a.session_id, "room_id": a.room_id, "day": a.day, "period": a.period} for a in allocs]
    val = validate_allocations(db, payload, workspace=workspace)
    if not val.passed:
        target.validation_passed = False
        target.hard_violations = val.hard_violations
        target.validation_errors_json = val.errors
        db.commit()
        raise ValueError(f"Validation failed before activation: {val.errors[0]}")

    prev_actives = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
        .all()
    )
    for pv in prev_actives:
        if pv.id != target.id:
            pv.is_active = False
            pv.status = "archived"

    target.is_active = True
    target.status = "active"
    target.activated_at = utcnow()

    resolved_disruptions = []
    if disruption_id:
        disruption = db.query(Disruption).filter(Disruption.id == disruption_id).first()
        if disruption:
            disruption.status = "resolved"
            disruption.resolved_version_id = target.id
            disruption.resolved_at = utcnow()
            resolved_disruptions.append(disruption)
    else:
        proposed_disruptions = db.query(Disruption).filter(Disruption.proposed_version_id == target.id).all()
        for d in proposed_disruptions:
            d.status = "resolved"
            d.resolved_version_id = target.id
            d.resolved_at = utcnow()
            resolved_disruptions.append(d)

    if resolved_disruptions and target.activated_at:
        earliest_created = min((d.created_at for d in resolved_disruptions if d.created_at), default=None)
        if earliest_created:
            c_aware = earliest_created if earliest_created.tzinfo else earliest_created.replace(tzinfo=timezone.utc)
            a_aware = target.activated_at if target.activated_at.tzinfo else target.activated_at.replace(tzinfo=timezone.utc)
            repair_ms = max(0, int((a_aware - c_aware).total_seconds() * 1000))
            snap = (
                db.query(OptimizationMetricSnapshot)
                .filter(OptimizationMetricSnapshot.version_id == target.id)
                .order_by(OptimizationMetricSnapshot.id.desc())
                .first()
            )
            if snap:
                snap.disruption_to_activation_ms = repair_ms
                snap.trigger_type = "reschedule"

    record_audit(
        db,
        action="ACTIVATE_VERSION",
        entity_type="timetable_version",
        entity_id=target.id,
        actor=actor,
        summary=f"Approved and activated Timetable v{target.version_number} ({target.label})",
        details={"version_number": target.version_number, "disruption_id": disruption_id},
        workspace=workspace,
    )
    db.add(
        Notification(
            workspace=workspace,
            target_role=None,
            title=f"Rescheduled Timetable v{target.version_number} Approved",
            message=f"Updated schedule ({target.label}) validated cleanly and activated across campus.",
            category="reschedule_approved",
            deep_link="/timetable",
        )
    )
    db.commit()
    return serialize_version(db, target, include_allocations=True)


def rollback_version(
    db: DBSession,
    target_version_id: int,
    reason: str,
    actor: str = "Administrator",
    workspace: str = "demo",
) -> Dict[str, Any]:
    target = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.id == target_version_id, TimetableVersion.workspace == workspace)
        .first()
    )
    if not target:
        raise ValueError(f"Target version {target_version_id} not found in {workspace} workspace.")
    if target.solver_status not in ("OPTIMAL", "FEASIBLE") or not target.validation_passed:
        raise ValueError("Cannot roll back to an unvalidated or failed timetable version.")

    current = get_active_version(db, workspace=workspace)
    if current and current.id != target.id:
        current.is_active = False
        current.status = "rolled_back"

    target.is_active = True
    target.status = "active"
    target.activated_at = utcnow()

    record_audit(
        db,
        action="ROLLBACK_VERSION",
        entity_type="timetable_version",
        entity_id=target.id,
        actor=actor,
        summary=f"Rolled back active timetable to v{target.version_number} ({reason})",
        details={
            "previous_active_id": current.id if current else None,
            "target_version_id": target.id,
            "reason": reason,
        },
        workspace=workspace,
    )
    db.commit()
    return serialize_version(db, target, include_allocations=True)


def compute_resilience_score(
    db: DBSession,
    workspace: str = "demo",
    candidate_version_id: Optional[int] = None,
    w_realloc: float = 0.45,
    w_continuity: float = 0.35,
    w_unresolved: float = 0.20,
) -> Dict[str, Any]:
    """Compute weighted Campus Resilience Score (0-100) strictly from stored versions & disruptions."""
    versions = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace)
        .order_by(TimetableVersion.version_number.desc())
        .all()
    )
    if not versions:
        return {"has_versions": False, "workspace": workspace, "resilience_score": 0.0, "comparisons": []}

    target = (
        next((v for v in versions if v.id == candidate_version_id), None)
        if candidate_version_id
        else get_active_version(db, workspace=workspace) or versions[0]
    )
    if not target:
        target = versions[0]

    def _score_version(v: TimetableVersion) -> Dict[str, Any]:
        allocs = db.query(Allocation).filter(Allocation.version_id == v.id).all()
        total_req = max(1, v.allocated_count + v.unallocated_count)
        changed = [a for a in allocs if a.is_changed]
        changed_cnt = len(changed)
        impacted_faculty = len({a.faculty_id for a in changed})
        impacted_batches = len({a.batch_id for a in changed})
        room_swaps = len([a for a in changed if a.previous_room_id != a.room_id])

        realloc_pct = round((v.allocated_count / total_req) * 100.0, 1)
        continuity_pct = round((max(0, v.allocated_count - changed_cnt) / max(1, total_req)) * 100.0, 1)
        unresolved_score = 100.0 if v.unallocated_count == 0 and v.hard_violations == 0 else max(
            0.0, 100.0 - (v.unallocated_count * 12.0 + v.hard_violations * 15.0)
        )

        # Normalize weights safely
        w_sum = max(0.01, w_realloc + w_continuity + w_unresolved)
        wr, wc, wu = w_realloc / w_sum, w_continuity / w_sum, w_unresolved / w_sum
        composite = round(
            max(0.0, min(100.0, wr * realloc_pct + wc * continuity_pct + wu * unresolved_score)),
            1,
        )
        return {
            "version_id": v.id,
            "version_number": v.version_number,
            "label": v.label,
            "solver_status": v.solver_status,
            "is_active": v.is_active,
            "validation_passed": v.validation_passed,
            "reallocation_rate_pct": realloc_pct,
            "preserved_continuity_pct": continuity_pct,
            "unresolved_score_pct": round(unresolved_score, 1),
            "unresolved_sessions_count": v.unallocated_count,
            "hard_violations": v.hard_violations,
            "changed_allocations_count": changed_cnt,
            "impacted_faculty_count": impacted_faculty,
            "impacted_batches_count": impacted_batches,
            "room_swaps_count": room_swaps,
            "recovery_time_ms": v.solve_time_ms,
            "resilience_score": composite,
            "weights": {"reallocation": round(wr, 2), "continuity": round(wc, 2), "unresolved": round(wu, 2)},
        }

    focused = _score_version(target)
    comparisons = [_score_version(v) for v in versions[:6]]
    return {
        "has_versions": True,
        "workspace": workspace,
        "focused": focused,
        "formula": "Resilience = w_realloc * Allocated% + w_continuity * Preserved% + w_unresolved * ConflictFree%",
        "comparisons": comparisons,
    }


def trigger_demo_scenario(db: DBSession, scenario: str, actor: str = "Administrator") -> Dict[str, Any]:
    """Prepare one of the hackathon demo scenarios cleanly from real DB entities."""
    if scenario == "reset":
        for r in db.query(Room).all():
            r.is_available = True
            r.unavailable_reason = None
        for f in db.query(Faculty).all():
            f.is_active = True
        for d in db.query(Disruption).filter(Disruption.status.in_(["open", "proposed", "failed"])).all():
            d.status = "reverted"
        record_audit(
            db,
            action="DEMO_RESET",
            entity_type="system",
            actor=actor,
            summary="Reset campus availability and open disruptions to clean baseline.",
        )
        db.commit()
        return {"scenario": "reset", "message": "All rooms, labs, and faculty restored to available status."}

    # Ensure an active baseline timetable exists first
    active = get_active_version(db)
    if not active:
        generate_timetable(
            db,
            GenerateRequest(label="Baseline Campus Timetable v1", activate_if_valid=True),
            actor=actor,
        )

    if scenario == "cse_lab_maintenance":
        lab = db.query(Room).filter(Room.room_code == "LAB-CSE01").first()
        if not lab:
            raise ValueError("CSE Lab 01 not found.")
        dis = create_disruption_record(
            db,
            DisruptionCreate(
                title="CSE Lab 01 Emergency Maintenance",
                disruption_type="laboratory_unavailable",
                resource_type="room",
                resource_id=lab.id,
                reason="Chilled-water HVAC & PDU electrical maintenance in CSE Lab 01",
                severity="critical",
                start_day=0,
                end_day=4,
                affected_periods=[1, 2, 3, 4, 5, 6, 7, 8],
            ),
            actor=actor,
        )
        return {"scenario": scenario, "disruption": dis}

    if scenario == "classroom_maintenance":
        rm = db.query(Room).filter(Room.room_code == "RM-A101").first()
        if not rm:
            raise ValueError("Classroom A-101 not found.")
        dis = create_disruption_record(
            db,
            DisruptionCreate(
                title="Classroom A-101 Acoustic & Projector Maintenance",
                disruption_type="classroom_unavailable",
                resource_type="room",
                resource_id=rm.id,
                reason="Ceiling acoustic tile & smart projector replacement",
                severity="medium",
                start_day=0,
                end_day=4,
                affected_periods=[1, 2, 3, 4, 5, 6, 7, 8],
            ),
            actor=actor,
        )
        return {"scenario": scenario, "disruption": dis}

    if scenario == "faculty_leave":
        fac = db.query(Faculty).filter(Faculty.faculty_code == "FAC-001").first()
        if not fac:
            raise ValueError("Faculty FAC-001 not found.")
        dis = create_disruption_record(
            db,
            DisruptionCreate(
                title=f"Emergency Medical Leave — {fac.name}",
                disruption_type="faculty_leave",
                resource_type="faculty",
                resource_id=fac.id,
                reason="Faculty emergency leave for full week — requires schedule or infeasibility evaluation",
                severity="high",
                start_day=0,
                end_day=4,
                affected_periods=[1, 2, 3, 4, 5, 6, 7, 8],
            ),
            actor=actor,
        )
        return {"scenario": scenario, "disruption": dis}

    if scenario == "infeasible_scenario":
        # Take all 3 GPU-equipped labs offline simultaneously so GPU lab courses have 0 compatible rooms
        labs = db.query(Room).filter(Room.room_code.in_(["LAB-CSE01", "LAB-CSE02", "LAB-AIDS01"])).all()
        created_disruptions = []
        for lab in labs:
            dis = create_disruption_record(
                db,
                DisruptionCreate(
                    title=f"Power Sub-Station Shutdown — {lab.name}",
                    disruption_type="maintenance",
                    resource_type="room",
                    resource_id=lab.id,
                    reason="Emergency Innovation Block power grid isolation (Infeasible Scenario Demo)",
                    severity="critical",
                    start_day=0,
                    end_day=4,
                    affected_periods=[1, 2, 3, 4, 5, 6, 7, 8],
                ),
                actor=actor,
            )
            created_disruptions.append(dis)
        res = execute_emergency_reschedule(
            db,
            RescheduleRequest(disruption_id=created_disruptions[-1]["id"]),
            actor=actor,
        )
        return {"scenario": scenario, "disruptions": created_disruptions, "reschedule_result": res}

    raise ValueError(f"Unknown demo scenario: {scenario}")
