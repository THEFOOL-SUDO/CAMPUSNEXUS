from collections import defaultdict
from typing import Any, Dict, List

from sqlalchemy.orm import Session as DBSession

from app.models import (
    Allocation,
    Batch,
    Course,
    DAYS,
    Disruption,
    Faculty,
    OptimizationMetricSnapshot,
    PERIODS,
    Room,
    Session,
)
from app.services.timetable_service import get_active_version


def compute_utilization_analytics(db: DBSession, workspace: str = "demo") -> Dict[str, Any]:
    active = get_active_version(db, workspace=workspace)
    rooms = db.query(Room).filter(Room.workspace == workspace).order_by(Room.room_code.asc()).all()
    batches = {b.id: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
    courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
    faculty_list = db.query(Faculty).filter(Faculty.workspace == workspace).all()
    sessions = db.query(Session).filter(Session.workspace == workspace).all()

    total_slots_per_room = 40  # 5 days x 8 periods
    allocations: List[Allocation] = (
        db.query(Allocation).filter(Allocation.version_id == active.id).all() if active else []
    )

    room_usage: Dict[int, int] = defaultdict(int)
    seat_sum = 0
    cap_sum = 0
    dept_sessions: Dict[str, int] = defaultdict(int)
    slot_heatmap = [[0 for _ in PERIODS] for _ in DAYS]
    faculty_hours: Dict[int, int] = defaultdict(int)

    room_map = {r.id: r for r in rooms}
    for a in allocations:
        room_usage[a.room_id] += 1
        faculty_hours[a.faculty_id] += 1
        slot_heatmap[a.day][a.period - 1] += 1
        batch = batches.get(a.batch_id)
        room = room_map.get(a.room_id)
        course = courses.get(a.course_id)
        if batch and room:
            seat_sum += batch.strength
            cap_sum += room.capacity
        if course:
            dept_sessions[course.department] += 1

    classrooms = [r for r in rooms if r.room_type != "laboratory"]
    labs = [r for r in rooms if r.room_type == "laboratory"]
    avail_classrooms = [r for r in classrooms if r.is_available]
    avail_labs = [r for r in labs if r.is_available]

    classroom_hours_used = sum(room_usage[r.id] for r in classrooms)
    lab_hours_used = sum(room_usage[r.id] for r in labs)
    classroom_capacity_hours = max(1, len(avail_classrooms) * total_slots_per_room)
    lab_capacity_hours = max(1, len(avail_labs) * total_slots_per_room)

    classroom_util_pct = round((classroom_hours_used / classroom_capacity_hours) * 100, 1)
    lab_util_pct = round((lab_hours_used / lab_capacity_hours) * 100, 1)
    seat_util_pct = round((seat_sum / cap_sum) * 100, 1) if cap_sum > 0 else 0.0

    room_breakdown = []
    underutilized_rooms = []
    for r in rooms:
        used = room_usage[r.id]
        avail_hrs = total_slots_per_room if r.is_available else 0
        unused_hrs = max(0, avail_hrs - used)
        pct = round((used / avail_hrs) * 100, 1) if avail_hrs > 0 else 0.0
        item = {
            "room_id": r.id,
            "room_code": r.room_code,
            "name": r.name,
            "building": r.building,
            "room_type": r.room_type,
            "capacity": r.capacity,
            "is_available": r.is_available,
            "used_hours": used,
            "available_hours": avail_hrs,
            "unused_hours": unused_hrs,
            "utilization_pct": pct,
        }
        room_breakdown.append(item)
        if r.is_available and pct < 15.0:
            underutilized_rooms.append(item)

    # Department breakdown
    dept_demand = []
    for dept in sorted({c.department for c in courses.values()} | set(dept_sessions.keys())):
        scheduled = dept_sessions.get(dept, 0)
        required = sum(1 for s in sessions if courses.get(s.course_id) and courses[s.course_id].department == dept)
        dept_demand.append({
            "department": dept,
            "scheduled_sessions": scheduled,
            "required_sessions": required,
            "share_pct": round((scheduled / max(1, len(allocations))) * 100, 1) if allocations else 0.0,
        })

    # Heatmap rows
    heatmap_data = []
    peak_slot = {"day": "Monday", "period": 1, "count": 0}
    for d_idx, d_name in enumerate(DAYS):
        row = {"day": d_name}
        for p_idx, p_num in enumerate(PERIODS):
            cnt = slot_heatmap[d_idx][p_idx]
            row[f"P{p_num}"] = cnt
            if cnt > peak_slot["count"]:
                peak_slot = {"day": d_name, "period": p_num, "count": cnt}
        heatmap_data.append(row)

    # Recommendations strictly derived from real computed metrics
    recommendations: List[Dict[str, str]] = []
    if not active:
        recommendations.append({
            "priority": "high",
            "title": "No Active Timetable Scheduled",
            "detail": f"{len(sessions)} mandatory weekly sessions await initial optimization via OR-Tools CP-SAT.",
        })
    else:
        if lab_util_pct < 35.0:
            recommendations.append({
                "priority": "info",
                "title": "High Laboratory Headroom Available",
                "detail": (
                    f"Laboratories are at {lab_util_pct}% weekly slot utilization ({lab_hours_used}/{lab_capacity_hours} hrs), "
                    "providing strong resilience for emergency lab rerouting."
                ),
            })
        if len(underutilized_rooms) > 0:
            sample_names = ", ".join(r["name"] for r in underutilized_rooms[:3])
            recommendations.append({
                "priority": "medium",
                "title": f"{len(underutilized_rooms)} Underutilized Rooms (<15% Weekly Usage)",
                "detail": f"Rooms such as {sample_names} have extensive open hours and can absorb overflow or maintenance shifts.",
            })
        if seat_util_pct < 82.0 and seat_util_pct > 0:
            recommendations.append({
                "priority": "info",
                "title": "Seat Capacity Alignment Opportunity",
                "detail": f"Average seat utilization is {seat_util_pct}%. Increasing the capacity-fit objective weight can tighten room-to-batch sizing.",
            })
        if peak_slot["count"] > 0:
            recommendations.append({
                "priority": "info",
                "title": f"Peak Demand Window: {peak_slot['day']} Period {peak_slot['period']}",
                "detail": f"{peak_slot['count']} concurrent rooms are occupied during {peak_slot['day']} P{peak_slot['period']}.",
            })

    # Distinct heuristic forecast (clearly labeled as projection, with honest history check)
    from app.models import TimetableVersion as TVModel
    hist_count = db.query(TVModel).filter(TVModel.workspace == workspace, TVModel.validation_passed == True).count()  # noqa: E712
    sufficient_history = hist_count >= 3
    forecast = {
        "is_forecast": True,
        "forecast_window": "Next Academic Term (16-week heuristic)",
        "methodology": "Heuristic projection (+10% projected enrollment growth across CSE & AI&DS cohorts)",
        "history_versions_count": hist_count,
        "sufficient_history": sufficient_history,
        "confidence": "medium" if sufficient_history else None,
        "warning": (
            None
            if sufficient_history
            else f"Insufficient historical snapshots ({hist_count}/3 validated versions). Confidence omitted; heuristic projection shown only."
        ),
        "projected_weekly_sessions": int(round(len(sessions) * 1.10)),
        "projected_lab_utilization_pct": min(100.0, round(lab_util_pct * 1.15, 1)),
        "projected_classroom_utilization_pct": min(100.0, round(classroom_util_pct * 1.10, 1)),
        "projected_bottleneck_labs": [
            r["name"] for r in room_breakdown if r["room_type"] == "laboratory" and r["utilization_pct"] >= 10.0
        ][:3],
    }

    snapshots = (
        db.query(OptimizationMetricSnapshot)
        .filter(OptimizationMetricSnapshot.workspace == workspace)
        .order_by(OptimizationMetricSnapshot.recorded_at.asc(), OptimizationMetricSnapshot.id.asc())
        .all()
    )
    latest_snap = snapshots[-1] if snapshots else None
    latest_reschedule = next((sn for sn in reversed(snapshots) if sn.disruption_to_activation_ms is not None), None)
    bld_used: Dict[str, int] = defaultdict(int)
    bld_cap: Dict[str, int] = defaultdict(int)
    for r in rooms:
        if r.is_available:
            bld_used[r.building] += room_usage[r.id]
            bld_cap[r.building] += total_slots_per_room
    building_util = [
        {
            "building": b,
            "used_hours": bld_used[b],
            "available_hours": bld_cap[b],
            "utilization_pct": round((bld_used[b] / max(1, bld_cap[b])) * 100, 1),
        }
        for b in sorted(bld_cap.keys())
    ]
    open_disruptions_count = db.query(Disruption).filter(Disruption.workspace == workspace, Disruption.status.in_(["open", "proposed"])).count()
    alloc_eff_pct = round((len(allocations) / max(1, len(sessions))) * 100, 1) if len(sessions) > 0 else 0.0

    return {
        "has_active_timetable": active is not None,
        "active_version_number": active.version_number if active else None,
        "summary": {
            "total_classrooms": len(classrooms),
            "available_classrooms": len(avail_classrooms),
            "total_labs": len(labs),
            "available_labs": len(avail_labs),
            "total_faculty": len(faculty_list),
            "total_batches": len(batches),
            "scheduled_sessions": len(allocations),
            "required_sessions": len(sessions),
            "unallocated_sessions": max(0, len(sessions) - len(allocations)),
            "classroom_utilization_pct": classroom_util_pct,
            "lab_utilization_pct": lab_util_pct,
            "seat_utilization_pct": seat_util_pct,
            "available_room_hours": sum(r["unused_hours"] for r in room_breakdown),
            "unused_time_slots": sum(r["unused_hours"] for r in room_breakdown),
            "peak_slot": peak_slot,
        },
        "kpis": {
            "unresolved_conflicts": (active.hard_violations if active else 0) + open_disruptions_count,
            "classroom_utilization_pct": classroom_util_pct,
            "lab_utilization_pct": lab_util_pct,
            "building_utilization": building_util,
            "seat_utilization_pct": seat_util_pct,
            "runtime_ms": latest_snap.runtime_ms if latest_snap else (active.solve_time_ms if active else 0),
            "queue_wait_ms": latest_snap.queue_wait_ms if latest_snap else 0,
            "disruption_to_activation_ms": latest_reschedule.disruption_to_activation_ms if latest_reschedule else None,
            "allocation_efficiency_pct": alloc_eff_pct,
            "hard_constraints_satisfied": bool(active and active.validation_passed and active.hard_violations == 0),
            "soft_objective_score": active.objective_score if active else None,
        },
        "snapshot_history": [
            {
                "id": sn.id,
                "version_id": sn.version_id,
                "trigger_type": sn.trigger_type,
                "solver_status": sn.solver_status,
                "unresolved_conflicts": sn.unresolved_conflicts,
                "classroom_utilization_pct": sn.classroom_utilization_pct,
                "lab_utilization_pct": sn.lab_utilization_pct,
                "seat_utilization_pct": sn.seat_utilization_pct,
                "runtime_ms": sn.runtime_ms,
                "queue_wait_ms": sn.queue_wait_ms,
                "allocation_efficiency_pct": sn.allocation_efficiency_pct,
                "soft_objective_score": sn.soft_objective_score,
                "recorded_at": sn.recorded_at.isoformat() if sn.recorded_at else None,
            }
            for sn in snapshots
        ],
        "has_sufficient_snapshot_history": len(snapshots) >= 2,
        "room_breakdown": room_breakdown,
        "underutilized_rooms": underutilized_rooms,
        "department_demand": dept_demand,
        "heatmap": heatmap_data,
        "recommendations": recommendations,
        "forecast": forecast,
    }


def compute_faculty_workload(db: DBSession, workspace: str = "demo") -> Dict[str, Any]:
    active = get_active_version(db, workspace=workspace)
    faculty_list = db.query(Faculty).filter(Faculty.workspace == workspace).order_by(Faculty.department.asc(), Faculty.name.asc()).all()
    allocations = (
        db.query(Allocation).filter(Allocation.version_id == active.id).all() if active else []
    )
    assigned_counts: Dict[int, int] = defaultdict(int)
    daily_spread: Dict[int, Dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for a in allocations:
        assigned_counts[a.faculty_id] += 1
        daily_spread[a.faculty_id][a.day] += 1

    items = []
    for f in faculty_list:
        hrs = assigned_counts.get(f.id, 0)
        pct = round((hrs / max(1, f.max_workload)) * 100, 1)
        items.append({
            "faculty_id": f.id,
            "faculty_code": f.faculty_code,
            "name": f.name,
            "department": f.department,
            "specialization": f.specialization,
            "is_active": f.is_active,
            "assigned_hours": hrs,
            "max_workload": f.max_workload,
            "utilization_pct": pct,
            "daily_hours": {DAYS[d]: daily_spread[f.id].get(d, 0) for d in range(5)},
        })

    active_loads = [i["assigned_hours"] for i in items if i["assigned_hours"] > 0]
    avg_load = round(sum(active_loads) / len(active_loads), 2) if active_loads else 0.0
    max_load = max(active_loads) if active_loads else 0
    open_disruptions = db.query(Disruption).filter(Disruption.workspace == workspace, Disruption.status.in_(["open", "proposed"])).count()

    return {
        "has_active_timetable": active is not None,
        "average_active_workload": avg_load,
        "peak_faculty_hours": max_load,
        "open_disruptions": open_disruptions,
        "faculty": items,
    }
