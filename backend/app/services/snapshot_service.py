from collections import defaultdict
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session as DBSession

from app.models import (
    Allocation,
    Batch,
    DAYS,
    OptimizationMetricSnapshot,
    Room,
    Session,
    TimetableVersion,
)


def record_optimization_snapshot(
    db: DBSession,
    version: TimetableVersion,
    trigger_type: str = "generate",
    queue_wait_ms: int = 0,
    disruption_to_activation_ms: Optional[int] = None,
) -> OptimizationMetricSnapshot:
    """
    Compute and persist genuine KPI telemetry for a solved/published TimetableVersion.
    Never invents past history; called strictly when a real run completes.
    """
    ws = version.workspace
    rooms = db.query(Room).filter(Room.workspace == ws).all()
    batches = {b.id: b for b in db.query(Batch).filter(Batch.workspace == ws).all()}
    total_required = db.query(Session).filter(Session.workspace == ws).count()
    allocs = db.query(Allocation).filter(Allocation.version_id == version.id).all()

    total_slots_per_room = len(DAYS) * 8  # 40 weekly slots
    room_usage: Dict[int, int] = defaultdict(int)
    seat_sum = 0
    cap_sum = 0
    room_map = {r.id: r for r in rooms}

    for a in allocs:
        room_usage[a.room_id] += 1
        batch = batches.get(a.batch_id)
        room = room_map.get(a.room_id)
        if batch and room:
            seat_sum += batch.strength
            cap_sum += room.capacity

    classrooms = [r for r in rooms if r.room_type != "laboratory" and r.is_available]
    labs = [r for r in rooms if r.room_type == "laboratory" and r.is_available]
    cls_hours = sum(room_usage[r.id] for r in classrooms)
    lab_hours = sum(room_usage[r.id] for r in labs)
    cls_util = round((cls_hours / max(1, len(classrooms) * total_slots_per_room)) * 100, 1)
    lab_util = round((lab_hours / max(1, len(labs) * total_slots_per_room)) * 100, 1)
    seat_util = round((seat_sum / cap_sum) * 100, 1) if cap_sum > 0 else 0.0
    alloc_eff = round((len(allocs) / max(1, total_required)) * 100, 1) if total_required > 0 else 0.0

    bld_used: Dict[str, int] = defaultdict(int)
    bld_cap: Dict[str, int] = defaultdict(int)
    for r in rooms:
        if r.is_available:
            bld_used[r.building] += room_usage[r.id]
            bld_cap[r.building] += total_slots_per_room
    building_util = {
        b: round((bld_used[b] / max(1, bld_cap[b])) * 100, 1)
        for b in sorted(bld_cap.keys())
    }

    snap = OptimizationMetricSnapshot(
        workspace=ws,
        version_id=version.id,
        trigger_type=trigger_type,
        solver_status=version.solver_status,
        unresolved_conflicts=version.hard_violations,
        classroom_utilization_pct=cls_util,
        lab_utilization_pct=lab_util,
        building_utilization_json=building_util,
        seat_utilization_pct=seat_util,
        runtime_ms=version.solve_time_ms,
        queue_wait_ms=max(0, queue_wait_ms),
        disruption_to_activation_ms=disruption_to_activation_ms,
        allocation_efficiency_pct=alloc_eff,
        hard_constraints_satisfied=bool(version.validation_passed and version.hard_violations == 0),
        soft_objective_score=version.objective_score,
    )
    db.add(snap)
    db.flush()
    return snap
