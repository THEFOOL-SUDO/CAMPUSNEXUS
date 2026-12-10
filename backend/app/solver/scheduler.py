import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple

from ortools.sat.python import cp_model
from sqlalchemy.orm import Session as DBSession

from app.models import (
    Batch,
    Course,
    DAYS,
    Disruption,
    Faculty,
    PERIODS,
    Room,
    Session,
)
from app.schemas import SolverWeights
from app.solver.validator import (
    ValidationResult,
    build_availability_blocks,
    build_room_equipment_map,
    validate_allocations,
)


@dataclass
class SolveOutput:
    solver_status: str  # OPTIMAL | FEASIBLE | INFEASIBLE | UNKNOWN
    objective_score: Optional[float]
    solve_time_ms: int
    allocated_count: int
    unallocated_count: int
    allocations: List[Dict[str, Any]] = field(default_factory=list)
    validation: Optional[ValidationResult] = None
    explanation: Dict[str, Any] = field(default_factory=dict)


def _is_room_compatible(
    ses: Session,
    room: Room,
    batch: Batch,
    room_eq_map: Dict[int, Set[str]],
    blocked_rooms: Set[int],
) -> bool:
    if room.id in blocked_rooms or not room.is_available:
        return False
    if room.capacity < batch.strength:
        return False
    if ses.required_room_type == "laboratory" and room.room_type != "laboratory":
        return False
    if ses.required_room_type == "classroom" and room.room_type == "laboratory":
        return False
    req_eq = set(ses.required_equipment_json or [])
    if not req_eq.issubset(room_eq_map.get(room.id, set())):
        return False
    return True


def solve_timetable(
    db: DBSession,
    weights: Optional[SolverWeights] = None,
    timeout_seconds: int = 15,
    baseline_allocations: Optional[Dict[int, Tuple[int, int, int]]] = None,
    disruptions: Optional[List[Disruption]] = None,
    workspace: str = "demo",
    blocked_periods: Optional[List[int]] = None,
    academic_year_id: Optional[int] = None,
    semester_id: Optional[int] = None,
    scope_department: Optional[str] = None,
) -> SolveOutput:
    """
    Solve campus timetable using Google OR-Tools CP-SAT scoped strictly to `workspace`.
    If baseline_allocations is provided (session_id -> (room_id, day, period)),
    minimizes changes from the baseline while satisfying all hard constraints and disruptions.
    If academic_year_id/semester_id is provided, merges recurring calendar blocks automatically.
    If scope_department is provided alongside baseline_allocations, freezes non-target department slots.
    """
    t0 = time.perf_counter()
    w = weights or SolverWeights()
    blocked_p_set = set(blocked_periods or [])

    from app.services.calendar_service import extract_calendar_solver_blocks
    cal_periods, cal_room_blocks = extract_calendar_solver_blocks(
        db, workspace=workspace, academic_year_id=academic_year_id, semester_id=semester_id
    )
    blocked_p_set.update(cal_periods)

    sessions = db.query(Session).filter(Session.workspace == workspace).order_by(Session.id.asc()).all()
    rooms = db.query(Room).filter(Room.workspace == workspace).order_by(Room.id.asc()).all()
    batches = {b.id: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
    courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
    faculty_map = {f.id: f for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()}
    room_map = {r.id: r for r in rooms}
    room_eq_map = build_room_equipment_map(db)

    ws_disruptions = disruptions
    if ws_disruptions is None:
        ws_disruptions = (
            db.query(Disruption)
            .filter(Disruption.workspace == workspace, Disruption.status.in_(["open", "proposed"]))
            .all()
        )

    faculty_blocks, room_blocks, blocked_rooms, blocked_faculty, _ = build_availability_blocks(
        db, disruptions=ws_disruptions
    )
    for rid, slots in cal_room_blocks.items():
        room_blocks[rid].update(slots)

    if not sessions:
        elapsed = int((time.perf_counter() - t0) * 1000)
        return SolveOutput(
            solver_status="INFEASIBLE",
            objective_score=None,
            solve_time_ms=elapsed,
            allocated_count=0,
            unallocated_count=0,
            explanation={
                "summary": "No course sessions exist in the database to schedule.",
                "infeasibility_reasons": ["Zero sessions configured."],
            },
        )

    # Pre-filter compatible (room, day, period) per session & detect immediate infeasibility
    session_candidates: Dict[int, List[Tuple[int, int, int]]] = {}
    infeasibility_reasons: List[str] = []

    # Check faculty workload feasibility first
    fac_demand: Dict[int, int] = defaultdict(int)
    fac_open_slots: Dict[int, int] = {}
    for f in faculty_map.values():
        if f.id in blocked_faculty:
            fac_open_slots[f.id] = 0
        else:
            blocked = len(faculty_blocks.get(f.id, set()))
            fac_open_slots[f.id] = max(0, 40 - blocked)

    for s in sessions:
        fac_demand[s.faculty_id] += 1

    for fid, demand in fac_demand.items():
        fac = faculty_map.get(fid)
        if not fac:
            infeasibility_reasons.append(f"Assigned faculty ID {fid} does not exist.")
            continue
        if fid in blocked_faculty:
            infeasibility_reasons.append(
                f"Faculty {fac.name} is inactive/unavailable but assigned {demand} weekly session(s)."
            )
        elif demand > fac.max_workload:
            infeasibility_reasons.append(
                f"Faculty {fac.name} assigned {demand} sessions, exceeding max_workload={fac.max_workload}."
            )
        elif demand > fac_open_slots.get(fid, 0):
            infeasibility_reasons.append(
                f"Faculty {fac.name} requires {demand} slots but only has {fac_open_slots.get(fid, 0)} available period(s)."
            )

    # Check room-slot pool capacity vs demand for laboratories & classrooms
    lab_sessions_count = sum(1 for s in sessions if s.required_room_type == "laboratory")
    total_lab_slots = 0
    for r in rooms:
        if r.room_type == "laboratory" and r.id not in blocked_rooms and r.is_available:
            total_lab_slots += 40 - len(room_blocks.get(r.id, set()))
    if lab_sessions_count > total_lab_slots:
        infeasibility_reasons.append(
            f"Insufficient laboratory capacity: {lab_sessions_count} lab sessions require slots, but only {total_lab_slots} lab-period slots are available."
        )

    for s in sessions:
        batch = batches.get(s.batch_id)
        if not batch:
            infeasibility_reasons.append(f"Batch ID {s.batch_id} missing for session {s.session_code}.")
            session_candidates[s.id] = []
            continue

        cands: List[Tuple[int, int, int]] = []
        # Partial / department-scoped re-optimization: freeze unaffected departments to baseline slot if valid
        if (
            scope_department
            and baseline_allocations
            and s.id in baseline_allocations
            and courses.get(s.course_id)
            and courses[s.course_id].department != scope_department
        ):
            b_rid, b_d, b_p = baseline_allocations[s.id]
            b_room = room_map.get(b_rid)
            if (
                b_room
                and _is_room_compatible(s, b_room, batch, room_eq_map, blocked_rooms)
                and b_p not in blocked_p_set
                and (b_d, b_p) not in faculty_blocks.get(s.faculty_id, set())
                and (b_d, b_p) not in room_blocks.get(b_rid, set())
            ):
                session_candidates[s.id] = [(b_rid, b_d, b_p)]
                continue

        compatible_rooms = [
            r for r in rooms if _is_room_compatible(s, r, batch, room_eq_map, blocked_rooms)
        ]
        f_blocks = faculty_blocks.get(s.faculty_id, set())

        for r in compatible_rooms:
            r_blocks = room_blocks.get(r.id, set())
            for d in range(len(DAYS)):
                for p in PERIODS:
                    if p in blocked_p_set:
                        continue
                    if (d, p) in f_blocks or (d, p) in r_blocks:
                        continue
                    cands.append((r.id, d, p))

        if not cands:
            course = courses.get(s.course_id)
            infeasibility_reasons.append(
                f"No feasible room/slot for {s.session_code} ({course.name if course else 'Course'}, "
                f"Batch {batch.batch_code} size {batch.strength}, type={s.required_room_type}, "
                f"equipment={s.required_equipment_json})."
            )
        session_candidates[s.id] = cands

    if infeasibility_reasons:
        elapsed = int((time.perf_counter() - t0) * 1000)
        corrective = _build_corrective_actions(infeasibility_reasons, blocked_p_set)
        return SolveOutput(
            solver_status="INFEASIBLE",
            objective_score=None,
            solve_time_ms=elapsed,
            allocated_count=0,
            unallocated_count=len(sessions),
            validation=ValidationResult(
                passed=False,
                hard_violations=len(infeasibility_reasons),
                errors=infeasibility_reasons[:15],
            ),
            explanation={
                "summary": "Pre-solve constraint check detected hard infeasibility before allocation.",
                "infeasibility_reasons": infeasibility_reasons[:15],
                "corrective_actions": corrective,
                "blocked_periods": sorted(blocked_p_set),
                "candidate_pool_checked": True,
            },
        )

    # Build CP-SAT Model
    model = cp_model.CpModel()
    x: Dict[Tuple[int, int, int, int], cp_model.IntVar] = {}

    room_slot_vars: Dict[Tuple[int, int, int], List[cp_model.IntVar]] = defaultdict(list)
    faculty_slot_vars: Dict[Tuple[int, int, int], List[cp_model.IntVar]] = defaultdict(list)
    batch_slot_vars: Dict[Tuple[int, int, int], List[cp_model.IntVar]] = defaultdict(list)
    course_batch_day_vars: Dict[Tuple[int, int, int], List[cp_model.IntVar]] = defaultdict(list)

    for s in sessions:
        s_vars: List[cp_model.IntVar] = []
        for rid, d, p in session_candidates[s.id]:
            var = model.NewBoolVar(f"x_s{s.id}_r{rid}_d{d}_p{p}")
            x[(s.id, rid, d, p)] = var
            s_vars.append(var)
            room_slot_vars[(rid, d, p)].append(var)
            faculty_slot_vars[(s.faculty_id, d, p)].append(var)
            batch_slot_vars[(s.batch_id, d, p)].append(var)
            course_batch_day_vars[(s.course_id, s.batch_id, d)].append(var)

        # Hard Constraint: Mandatory weekly session allocated exactly once
        model.AddExactlyOne(s_vars)

    # Hard Constraint: Room uniqueness
    for vars_list in room_slot_vars.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)

    # Hard Constraint: Faculty uniqueness
    for vars_list in faculty_slot_vars.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)

    # Hard Constraint: Batch uniqueness
    for vars_list in batch_slot_vars.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)

    # Soft Objectives
    objective_terms: List[Any] = []

    # 1. Capacity fit & room preference
    for (sid, rid, d, p), var in x.items():
        ses = next(ss for ss in sessions if ss.id == sid)
        batch = batches[ses.batch_id]
        room = room_map[rid]
        waste = max(0, room.capacity - batch.strength)
        if w.capacity_fit > 0 and waste > 0:
            objective_terms.append(var * (w.capacity_fit * (waste // 3)))

    # 2. Week distribution: penalize >1 session of same course+batch on same day
    if w.week_distribution > 0:
        for (_cid, _bid, _d), vars_list in course_batch_day_vars.items():
            if len(vars_list) > 1:
                excess = model.NewIntVar(0, len(vars_list), f"wk_{_cid}_{_bid}_{_d}")
                model.Add(excess >= sum(vars_list) - 1)
                objective_terms.append(excess * (w.week_distribution * 12))

    # 3. Faculty idle gaps & >2 consecutive periods
    faculty_ids_used = sorted({s.faculty_id for s in sessions})
    if w.faculty_idle_gap > 0 or w.consecutive_sessions > 0:
        for fid in faculty_ids_used:
            for d in range(len(DAYS)):
                teach_vars: Dict[int, cp_model.IntVar] = {}
                for p in PERIODS:
                    vlist = faculty_slot_vars.get((fid, d, p), [])
                    if not vlist:
                        continue
                    tv = model.NewBoolVar(f"ft_{fid}_{d}_{p}")
                    model.Add(tv == sum(vlist))
                    teach_vars[p] = tv

                if w.consecutive_sessions > 0:
                    for p in range(1, 7):
                        if p in teach_vars and (p + 1) in teach_vars and (p + 2) in teach_vars:
                            consec3 = model.NewBoolVar(f"fc3_{fid}_{d}_{p}")
                            model.AddBoolAnd([teach_vars[p], teach_vars[p + 1], teach_vars[p + 2]]).OnlyEnforceIf(consec3)
                            model.Add(teach_vars[p] + teach_vars[p + 1] + teach_vars[p + 2] <= 2).OnlyEnforceIf(consec3.Not())
                            objective_terms.append(consec3 * (w.consecutive_sessions * 8))

                if w.faculty_idle_gap > 0:
                    for p in range(2, 8):
                        if (p - 1) in teach_vars and p in teach_vars and (p + 1) in teach_vars:
                            gap1 = model.NewBoolVar(f"fg_{fid}_{d}_{p}")
                            model.Add(gap1 >= teach_vars[p - 1] + teach_vars[p + 1] - teach_vars[p] - 1)
                            objective_terms.append(gap1 * (w.faculty_idle_gap * 10))

    # 4. Batch >2 consecutive periods
    if w.consecutive_sessions > 0:
        for bid in batches.keys():
            for d in range(len(DAYS)):
                b_vars: Dict[int, cp_model.IntVar] = {}
                for p in PERIODS:
                    vlist = batch_slot_vars.get((bid, d, p), [])
                    if vlist:
                        bv = model.NewBoolVar(f"bt_{bid}_{d}_{p}")
                        model.Add(bv == sum(vlist))
                        b_vars[p] = bv
                for p in range(1, 7):
                    if p in b_vars and (p + 1) in b_vars and (p + 2) in b_vars:
                        b_consec = model.NewBoolVar(f"bc3_{bid}_{d}_{p}")
                        model.AddBoolAnd([b_vars[p], b_vars[p + 1], b_vars[p + 2]]).OnlyEnforceIf(b_consec)
                        model.Add(b_vars[p] + b_vars[p + 1] + b_vars[p + 2] <= 2).OnlyEnforceIf(b_consec.Not())
                        objective_terms.append(b_consec * (w.consecutive_sessions * 6))

    # 5. Minimum-disruption objective when rescheduling from a baseline
    if baseline_allocations:
        change_penalty = w.disruption_change_penalty * 20
        for s in sessions:
            base = baseline_allocations.get(s.id)
            if not base:
                continue
            b_rid, b_d, b_p = base
            # If the exact baseline slot/room is available, heavily penalize moving away from it
            if (s.id, b_rid, b_d, b_p) in x:
                moved_var = model.NewBoolVar(f"moved_{s.id}")
                model.Add(moved_var == 1 - x[(s.id, b_rid, b_d, b_p)])
                objective_terms.append(moved_var * change_penalty)
            else:
                # Session was disrupted; prefer keeping same day/period in a different room over changing slot too
                same_slot_vars = [
                    var for (sid, _rid, d, p), var in x.items()
                    if sid == s.id and d == b_d and p == b_p
                ]
                if same_slot_vars:
                    slot_changed = model.NewBoolVar(f"slotchg_{s.id}")
                    model.Add(slot_changed == 1 - sum(same_slot_vars))
                    objective_terms.append(slot_changed * max(10, w.disruption_change_penalty))

    # 6. Slight balance across labs/rooms so resources distribute evenly across LAB-CSE01, LAB-CSE02, etc.
    if not baseline_allocations:
        for r in rooms:
            if r.room_type == "laboratory":
                r_total = []
                for d in range(len(DAYS)):
                    for p in PERIODS:
                        r_total.extend(room_slot_vars.get((r.id, d, p), []))
                if r_total:
                    # Penalize squared/excess load above 4 sessions per lab so labs share work evenly
                    excess_lab = model.NewIntVar(0, 40, f"labload_{r.id}")
                    model.Add(excess_lab >= sum(r_total) - 4)
                    objective_terms.append(excess_lab * 15)

    if objective_terms:
        model.Minimize(sum(objective_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(timeout_seconds)
    solver.parameters.num_search_workers = 4
    solver.parameters.random_seed = 42

    status_code = solver.Solve(model)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    status_map = {
        cp_model.OPTIMAL: "OPTIMAL",
        cp_model.FEASIBLE: "FEASIBLE",
        cp_model.INFEASIBLE: "INFEASIBLE",
    }
    solver_status = status_map.get(status_code, "UNKNOWN")

    if solver_status not in ("OPTIMAL", "FEASIBLE"):
        diag = _diagnose_infeasibility(sessions, session_candidates, room_map, batches, faculty_map, courses)
        return SolveOutput(
            solver_status=solver_status,
            objective_score=None,
            solve_time_ms=elapsed_ms,
            allocated_count=0,
            unallocated_count=len(sessions),
            validation=ValidationResult(
                passed=False,
                hard_violations=max(1, len(diag)),
                errors=diag,
            ),
            explanation={
                "summary": (
                    "OR-Tools CP-SAT proved the scheduling problem INFEASIBLE under current resource constraints."
                    if solver_status == "INFEASIBLE"
                    else f"Solver terminated with status {solver_status} within {timeout_seconds}s timeout."
                ),
                "infeasibility_reasons": diag,
                "corrective_actions": _build_corrective_actions(diag, blocked_p_set),
                "blocked_periods": sorted(blocked_p_set),
                "timeout_seconds": timeout_seconds,
            },
        )

    # Extract allocations
    extracted: List[Dict[str, Any]] = []
    changed_details: List[Dict[str, Any]] = []
    for (sid, rid, d, p), var in x.items():
        if solver.Value(var) == 1:
            ses = next(ss for ss in sessions if ss.id == sid)
            is_changed = False
            change_reason = None
            prev_rid = prev_d = prev_p = None
            if baseline_allocations and sid in baseline_allocations:
                b_rid, b_d, b_p = baseline_allocations[sid]
                if (rid, d, p) != (b_rid, b_d, b_p):
                    is_changed = True
                    prev_rid, prev_d, prev_p = b_rid, b_d, b_p
                    prev_room = room_map.get(b_rid)
                    new_room = room_map.get(rid)
                    change_reason = (
                        f"Moved from {prev_room.name if prev_room else b_rid} ({DAYS[b_d]} P{b_p}) "
                        f"to {new_room.name if new_room else rid} ({DAYS[d]} P{p})"
                    )
                    changed_details.append(
                        {
                            "session_code": ses.session_code,
                            "course": courses[ses.course_id].name,
                            "batch": batches[ses.batch_id].batch_code,
                            "from": f"{prev_room.name if prev_room else b_rid} | {DAYS[b_d]} P{b_p}",
                            "to": f"{new_room.name if new_room else rid} | {DAYS[d]} P{p}",
                        }
                    )

            extracted.append(
                {
                    "session_id": sid,
                    "course_id": ses.course_id,
                    "batch_id": ses.batch_id,
                    "faculty_id": ses.faculty_id,
                    "room_id": rid,
                    "day": d,
                    "period": p,
                    "is_changed": is_changed,
                    "change_reason": change_reason,
                    "previous_room_id": prev_rid,
                    "previous_day": prev_d,
                    "previous_period": prev_p,
                }
            )

    # Independent verification!
    validation = validate_allocations(db, extracted, disruptions=ws_disruptions, workspace=workspace)
    obj_val = float(solver.ObjectiveValue()) if objective_terms else 0.0

    explanation = {
        "summary": (
            f"CP-SAT found an {solver_status} schedule in {elapsed_ms} ms "
            f"for {len(extracted)}/{len(sessions)} sessions with {validation.hard_violations} hard violations."
        ),
        "solver_status": solver_status,
        "objective_score": obj_val,
        "changed_sessions_count": len(changed_details),
        "preserved_sessions_count": len(extracted) - len(changed_details),
        "changed_details": changed_details,
        "soft_metrics": validation.metrics,
        "weights": w.model_dump(),
        "calendar_aware": bool(academic_year_id or semester_id or cal_periods or cal_room_blocks),
        "calendar_blocked_periods": sorted(cal_periods),
        "scope_department": scope_department,
        "hard_constraints_checked": 9,
    }

    return SolveOutput(
        solver_status=solver_status,
        objective_score=obj_val,
        solve_time_ms=elapsed_ms,
        allocated_count=len(extracted),
        unallocated_count=len(sessions) - len(extracted),
        allocations=extracted,
        validation=validation,
        explanation=explanation,
    )


def _diagnose_infeasibility(
    sessions: List[Session],
    session_candidates: Dict[int, List[Tuple[int, int, int]]],
    room_map: Dict[int, Room],
    batches: Dict[int, Batch],
    faculty_map: Dict[int, Faculty],
    courses: Dict[int, Course],
) -> List[str]:
    reasons: List[str] = []
    # Find bottlenecks: rooms shared by too many sessions relative to open slots
    room_demand: Dict[int, int] = defaultdict(int)
    room_slots: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)
    for s in sessions:
        cands = session_candidates.get(s.id, [])
        rooms_for_s = {rid for rid, _d, _p in cands}
        if len(rooms_for_s) == 1:
            only_rid = next(iter(rooms_for_s))
            room_demand[only_rid] += 1
        for rid, d, p in cands:
            room_slots[rid].add((d, p))

    for rid, demand in room_demand.items():
        avail_count = len(room_slots.get(rid, set()))
        if demand > avail_count:
            r = room_map.get(rid)
            reasons.append(
                f"Bottleneck on {r.name if r else rid}: {demand} mandatory session(s) exclusively require this room, but only {avail_count} open slot(s) exist."
            )

    # Check sessions with very tight candidate sets
    tight = sorted(sessions, key=lambda s: len(session_candidates.get(s.id, [])))[:5]
    for s in tight:
        cands = session_candidates.get(s.id, [])
        if len(cands) < 5:
            reasons.append(
                f"Tightly constrained session {s.session_code} ({courses[s.course_id].name}, "
                f"{batches[s.batch_id].batch_code}, {faculty_map[s.faculty_id].name}) has only {len(cands)} valid slot-room options."
            )

    if not reasons:
        reasons.append(
            "Combined faculty, batch, and room-equipment capacity constraints cannot be satisfied simultaneously across the available periods."
        )
    return reasons


def _build_corrective_actions(reasons: List[str], blocked_p_set: Set[int]) -> List[Dict[str, str]]:
    actions: List[Dict[str, str]] = []
    joined = " ".join(reasons).lower()
    if "laboratory" in joined or "lab-period" in joined or "equipment" in joined:
        actions.append({
            "category": "lab_capacity",
            "title": "Restore or Add Compatible Laboratories",
            "action": "Re-enable offline labs or authorize an alternate laboratory with required equipment.",
        })
    if "max_workload" in joined or "faculty" in joined:
        actions.append({
            "category": "faculty_load",
            "title": "Rebalance Teaching Assignments",
            "action": "Assign an alternate qualified faculty member or raise max_workload / unblock faculty slots.",
        })
    if "capacity" in joined or "no feasible room" in joined:
        actions.append({
            "category": "room_fit",
            "title": "Check Room Capacity vs Batch Strength",
            "action": "Ensure at least one available room meets batch size and course equipment tags.",
        })
    if blocked_p_set:
        actions.append({
            "category": "schedule_window",
            "title": "Relax Blocked / Lunch Periods",
            "action": f"Blocked periods {sorted(blocked_p_set)} reduced total weekly slots; unblock slots if congestion persists.",
        })
    if not actions:
        actions.append({
            "category": "general",
            "title": "Review Tightly Constrained Courses",
            "action": "Inspect disruptions, room blocks, and course hour totals before re-running CP-SAT.",
        })
    return actions
