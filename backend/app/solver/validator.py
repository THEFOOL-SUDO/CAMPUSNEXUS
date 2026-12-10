from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session as DBSession

from app.models import (
    Availability,
    Batch,
    DAYS,
    Disruption,
    Faculty,
    Room,
    RoomEquipment,
    Session,
)


@dataclass
class ValidationResult:
    passed: bool
    hard_violations: int
    errors: List[str] = field(default_factory=list)
    metrics: Dict[str, Any] = field(default_factory=dict)


def build_room_equipment_map(db: DBSession) -> Dict[int, Set[str]]:
    links = db.query(RoomEquipment).all()
    eq_map: Dict[int, Set[str]] = defaultdict(set)
    for link in links:
        if link.status == "operational" and link.equipment is not None:
            eq_map[link.room_id].add(link.equipment.name)
    return eq_map


def build_availability_blocks(db: DBSession, disruptions: Optional[List[Disruption]] = None) -> Tuple[
    Dict[int, Set[Tuple[int, int]]],
    Dict[int, Set[Tuple[int, int]]],
    Set[int],
    Set[int],
    Set[str],
]:
    """
    Returns:
      faculty_slot_blocks: faculty_id -> {(day, period)}
      room_slot_blocks: room_id -> {(day, period)}
      blocked_rooms: set of completely unavailable room_ids
      blocked_faculty: set of inactive faculty_ids
      failed_equipment_names: set of equipment names down campus-wide (if any equipment disruption)
    """
    faculty_slot_blocks: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)
    room_slot_blocks: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)

    for av in db.query(Availability).filter(Availability.is_available == False).all():  # noqa: E712
        if av.resource_type == "faculty":
            faculty_slot_blocks[av.resource_id].add((av.day, av.period))
        elif av.resource_type == "room":
            room_slot_blocks[av.resource_id].add((av.day, av.period))

    blocked_rooms = {
        r.id for r in db.query(Room).filter(Room.is_available == False).all()  # noqa: E712
    }
    blocked_faculty = {
        f.id for f in db.query(Faculty).filter(Faculty.is_active == False).all()  # noqa: E712
    }
    failed_equipment_names: Set[str] = set()

    active_disruptions = (
        disruptions
        if disruptions is not None
        else db.query(Disruption).filter(Disruption.status.in_(["open", "proposed"])).all()
    )
    for d in active_disruptions:
        periods = d.affected_periods_json or [1, 2, 3, 4, 5, 6, 7, 8]
        for day in range(d.start_day, d.end_day + 1):
            for p in periods:
                if d.resource_type == "room":
                    room_slot_blocks[d.resource_id].add((day, p))
                elif d.resource_type == "faculty":
                    faculty_slot_blocks[d.resource_id].add((day, p))

    return (
        faculty_slot_blocks,
        room_slot_blocks,
        blocked_rooms,
        blocked_faculty,
        failed_equipment_names,
    )


def validate_allocations(
    db: DBSession,
    allocations: List[Dict[str, Any]],
    disruptions: Optional[List[Disruption]] = None,
    workspace: Optional[str] = None,
) -> ValidationResult:
    """
    Independently verify every hard constraint against database records and active disruptions.
    allocations item keys: session_id, room_id, day, period
    """
    errors: List[str] = []

    if workspace is None and allocations:
        first_sid = allocations[0].get("session_id")
        if first_sid is not None:
            first_ses = db.query(Session).filter(Session.id == first_sid).first()
            if first_ses:
                workspace = first_ses.workspace

    sess_q = db.query(Session)
    room_q = db.query(Room)
    batch_q = db.query(Batch)
    fac_q = db.query(Faculty)
    if workspace:
        sess_q = sess_q.filter(Session.workspace == workspace)
        room_q = room_q.filter(Room.workspace == workspace)
        batch_q = batch_q.filter(Batch.workspace == workspace)
        fac_q = fac_q.filter(Faculty.workspace == workspace)

    sessions = {s.id: s for s in sess_q.all()}
    rooms = {r.id: r for r in room_q.all()}
    batches = {b.id: b for b in batch_q.all()}
    faculty_map = {f.id: f for f in fac_q.all()}
    room_eq_map = build_room_equipment_map(db)
    ws_disruptions = disruptions
    if ws_disruptions is None and workspace:
        ws_disruptions = (
            db.query(Disruption)
            .filter(Disruption.workspace == workspace, Disruption.status.in_(["open", "proposed"]))
            .all()
        )
    faculty_blocks, room_blocks, blocked_rooms, blocked_faculty, _ = build_availability_blocks(
        db, disruptions=ws_disruptions
    )

    seen_sessions: Set[int] = set()
    faculty_slots: Dict[Tuple[int, int, int], int] = {}
    room_slots: Dict[Tuple[int, int, int], int] = {}
    batch_slots: Dict[Tuple[int, int, int], int] = {}

    faculty_daily_periods: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    batch_course_rooms: Dict[Tuple[int, int], Set[int]] = defaultdict(set)
    faculty_total_sessions: Dict[int, int] = defaultdict(int)
    wasted_seats_total = 0

    for item in allocations:
        sid = item["session_id"]
        rid = item["room_id"]
        day = item["day"]
        period = item["period"]

        if sid not in sessions:
            errors.append(f"Unknown session ID {sid} in allocation.")
            continue
        if rid not in rooms:
            errors.append(f"Unknown room ID {rid} in allocation.")
            continue

        ses = sessions[sid]
        room = rooms[rid]
        batch = batches.get(ses.batch_id)
        fac = faculty_map.get(ses.faculty_id)

        if sid in seen_sessions:
            errors.append(f"Duplicate allocation for session {ses.session_code}.")
        seen_sessions.add(sid)

        if day < 0 or day > 4 or period < 1 or period > 8:
            errors.append(f"Invalid slot (day={day}, period={period}) for {ses.session_code}.")
            continue

        # 1. Faculty collision
        fk = (ses.faculty_id, day, period)
        if fk in faculty_slots:
            errors.append(
                f"Faculty collision: {fac.name if fac else ses.faculty_id} double-booked on {DAYS[day]} P{period}."
            )
        faculty_slots[fk] = sid

        # 2. Room collision
        rk = (rid, day, period)
        if rk in room_slots:
            errors.append(
                f"Room collision: {room.name} double-booked on {DAYS[day]} P{period}."
            )
        room_slots[rk] = sid

        # 3. Batch collision
        bk = (ses.batch_id, day, period)
        if bk in batch_slots:
            errors.append(
                f"Batch collision: {batch.batch_code if batch else ses.batch_id} double-booked on {DAYS[day]} P{period}."
            )
        batch_slots[bk] = sid

        # 4. Room capacity
        if batch and room.capacity < batch.strength:
            errors.append(
                f"Capacity violation: {room.name} (cap {room.capacity}) < {batch.batch_code} (strength {batch.strength})."
            )
        elif batch:
            wasted_seats_total += max(0, room.capacity - batch.strength)

        # 5. Room type
        if ses.required_room_type == "laboratory" and room.room_type != "laboratory":
            errors.append(
                f"Room type violation: {ses.session_code} requires laboratory, assigned {room.name} ({room.room_type})."
            )
        elif ses.required_room_type == "classroom" and room.room_type == "laboratory":
            errors.append(
                f"Room type violation: theory session {ses.session_code} placed in laboratory {room.name}."
            )

        # 6. Required equipment
        req_eq = set(ses.required_equipment_json or [])
        avail_eq = room_eq_map.get(rid, set())
        missing_eq = req_eq - avail_eq
        if missing_eq:
            errors.append(
                f"Equipment missing in {room.name} for {ses.session_code}: {sorted(missing_eq)}."
            )

        # 7. Faculty availability
        if ses.faculty_id in blocked_faculty:
            errors.append(
                f"Faculty inactive: {fac.name if fac else ses.faculty_id} assigned to {ses.session_code}."
            )
        if (day, period) in faculty_blocks.get(ses.faculty_id, set()):
            errors.append(
                f"Faculty unavailable: {fac.name if fac else ses.faculty_id} on {DAYS[day]} P{period}."
            )

        # 8. Room availability
        if rid in blocked_rooms:
            errors.append(
                f"Room unavailable: {room.name} is marked unavailable ({room.unavailable_reason or 'offline'})."
            )
        if (day, period) in room_blocks.get(rid, set()):
            errors.append(
                f"Room blocked on {DAYS[day]} P{period}: {room.name}."
            )

        faculty_daily_periods[(ses.faculty_id, day)].append(period)
        batch_course_rooms[(ses.batch_id, ses.course_id)].add(rid)
        faculty_total_sessions[ses.faculty_id] += 1

    # 9. Mandatory weekly sessions
    missing_sessions = set(sessions.keys()) - seen_sessions
    for msid in sorted(missing_sessions):
        errors.append(f"Unallocated mandatory session: {sessions[msid].session_code}.")

    # Soft metrics
    faculty_idle_gaps = 0
    max_consecutive_violations = 0
    for (_fid, _day), plist in faculty_daily_periods.items():
        if len(plist) > 1:
            psorted = sorted(plist)
            span = psorted[-1] - psorted[0] + 1
            faculty_idle_gaps += span - len(psorted)
            # Check >2 consecutive
            streak = 1
            for i in range(1, len(psorted)):
                if psorted[i] == psorted[i - 1] + 1:
                    streak += 1
                    if streak > 2:
                        max_consecutive_violations += 1
                else:
                    streak = 1

    room_changes = sum(max(0, len(rset) - 1) for rset in batch_course_rooms.values())
    workload_exceeded = sum(
        1 for fid, count in faculty_total_sessions.items()
        if fid in faculty_map and count > faculty_map[fid].max_workload
    )
    if workload_exceeded > 0:
        errors.append(f"{workload_exceeded} faculty member(s) exceed maximum weekly workload.")

    metrics = {
        "total_sessions": len(sessions),
        "allocated_sessions": len(seen_sessions),
        "unallocated_sessions": len(missing_sessions),
        "faculty_idle_gaps": faculty_idle_gaps,
        "consecutive_overruns": max_consecutive_violations,
        "room_changes": room_changes,
        "wasted_seats_total": wasted_seats_total,
    }

    return ValidationResult(
        passed=(len(errors) == 0),
        hard_violations=len(errors),
        errors=errors,
        metrics=metrics,
    )
