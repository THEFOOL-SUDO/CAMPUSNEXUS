from collections import defaultdict
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session as DBSession

from app.models import (
    Allocation,
    Availability,
    Building,
    DAYS,
    Disruption,
    Floor,
    PERIODS,
    PERIOD_LABELS,
    Room,
    RoomEquipment,
    TimetableVersion,
)


def compute_digital_twin(
    db: DBSession,
    day: int = 0,
    period: int = 1,
    version_id: Optional[int] = None,
    building: Optional[str] = None,
    floor: Optional[int] = None,
    department: Optional[str] = None,
    room_type: Optional[str] = None,
    status_filter: Optional[str] = None,
    workspace: str = "demo",
) -> Dict[str, Any]:
    versions = (
        db.query(TimetableVersion)
        .filter(
            TimetableVersion.workspace == workspace,
            TimetableVersion.validation_passed == True,  # noqa: E712
        )
        .order_by(TimetableVersion.version_number.desc())
        .all()
    )
    selected_version = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.id == version_id, TimetableVersion.workspace == workspace)
        .first()
        if version_id is not None
        else (
            db.query(TimetableVersion)
            .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
            .order_by(TimetableVersion.version_number.desc())
            .first()
        )
    )

    allocs: List[Allocation] = (
        db.query(Allocation)
        .filter(Allocation.version_id == selected_version.id)
        .all()
        if selected_version
        else []
    )

    alloc_by_room_slot: Dict[int, Dict[Tuple[int, int], Allocation]] = defaultdict(dict)
    room_depts: Dict[int, Set[str]] = defaultdict(set)
    period_counts: Dict[Tuple[int, int], int] = defaultdict(int)
    for a in allocs:
        alloc_by_room_slot[a.room_id][(a.day, a.period)] = a
        period_counts[(a.day, a.period)] += 1
        if a.course and a.course.department:
            room_depts[a.room_id].add(a.course.department)

    slot_blocks: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)
    block_reasons: Dict[Tuple[int, int, int], str] = {}

    for av in (
        db.query(Availability)
        .filter(Availability.resource_type == "room", Availability.is_available == False)  # noqa: E712
        .all()
    ):
        slot_blocks[av.resource_id].add((av.day, av.period))
        block_reasons[(av.resource_id, av.day, av.period)] = av.reason or "Blocked in availability matrix"

    active_disruptions = (
        db.query(Disruption)
        .filter(
            Disruption.workspace == workspace,
            Disruption.resource_type == "room",
            Disruption.status.in_(["open", "proposed"]),
        )
        .all()
    )
    for dis in active_disruptions:
        periods = dis.affected_periods_json or list(PERIODS)
        for d in range(dis.start_day, dis.end_day + 1):
            for p in periods:
                slot_blocks[dis.resource_id].add((d, p))
                block_reasons[(dis.resource_id, d, p)] = dis.reason

    buildings_rows = (
        db.query(Building)
        .filter(Building.workspace == workspace)
        .order_by(Building.id.asc())
        .all()
    )
    floors_rows = (
        db.query(Floor)
        .filter(Floor.workspace == workspace)
        .order_by(Floor.building_id.asc(), Floor.floor_number.asc())
        .all()
    )
    rooms = (
        db.query(Room)
        .filter(Room.workspace == workspace)
        .order_by(Room.building.asc(), Room.floor.asc(), Room.room_code.asc())
        .all()
    )

    eq_by_room: Dict[int, List[str]] = defaultdict(list)
    for link in db.query(RoomEquipment).all():
        if link.equipment and link.status == "operational":
            eq_by_room[link.room_id].append(link.equipment.name)

    computed_rooms: List[Dict[str, Any]] = []
    status_counts = {"available": 0, "occupied": 0, "upcoming": 0, "unavailable": 0}
    provenance_counts = {"verified": 0, "estimated": 0, "uploaded": 0}
    building_stats: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {"total": 0, "available": 0, "occupied": 0, "upcoming": 0, "unavailable": 0, "used_hours": 0}
    )

    for r in rooms:
        r_allocs = alloc_by_room_slot.get(r.id, {})
        r_blocks = slot_blocks.get(r.id, set())

        is_slot_blocked = (not r.is_available) or ((day, period) in r_blocks)
        current_alloc = r_allocs.get((day, period))

        upcoming_today = [
            p for p in PERIODS if p > period and (day, p) in r_allocs and (day, p) not in r_blocks
        ]

        if is_slot_blocked:
            computed_status = "unavailable"
        elif current_alloc is not None:
            computed_status = "occupied"
        elif upcoming_today:
            computed_status = "upcoming"
        else:
            computed_status = "available"

        next_session = None
        for d_scan in range(day, 5):
            start_p = period + 1 if d_scan == day else 1
            for p_scan in range(start_p, 9):
                a_next = r_allocs.get((d_scan, p_scan))
                if a_next:
                    next_session = {
                        "day": d_scan,
                        "day_name": DAYS[d_scan],
                        "period": p_scan,
                        "period_label": PERIOD_LABELS.get(p_scan, f"P{p_scan}"),
                        "course_code": a_next.course.course_code if a_next.course else "",
                        "course_name": a_next.course.name if a_next.course else "",
                        "batch_code": a_next.batch.batch_code if a_next.batch else "",
                        "faculty_name": a_next.faculty.name if a_next.faculty else "",
                    }
                    break
            if next_session:
                break

        next_available_slot = None
        if not is_slot_blocked and current_alloc is None:
            next_available_slot = {
                "immediate": True,
                "day": day,
                "day_name": DAYS[day],
                "period": period,
                "label": f"Immediate ({DAYS[day]} P{period})",
            }
        elif r.is_available:
            for offset in range(0, 5):
                d_scan = (day + offset) % 5
                start_p = period + 1 if offset == 0 else 1
                for p_scan in range(start_p, 9):
                    if (d_scan, p_scan) not in r_allocs and (d_scan, p_scan) not in r_blocks:
                        next_available_slot = {
                            "immediate": False,
                            "day": d_scan,
                            "day_name": DAYS[d_scan],
                            "period": p_scan,
                            "label": f"{DAYS[d_scan]} P{p_scan} ({PERIOD_LABELS.get(p_scan, '')})",
                        }
                        break
                if next_available_slot:
                    break

        used_hours = len(r_allocs)
        utilization_pct = round((used_hours / 40.0) * 100, 1) if r.is_available else 0.0

        weekly_matrix = []
        for d_idx in range(5):
            row_slots = []
            for p_num in PERIODS:
                if not r.is_available or (d_idx, p_num) in r_blocks:
                    row_slots.append("blocked")
                elif (d_idx, p_num) in r_allocs:
                    row_slots.append("occupied")
                else:
                    row_slots.append("free")
            weekly_matrix.append({"day": DAYS[d_idx], "slots": row_slots})

        depts = sorted(room_depts.get(r.id, set()))
        src = r.source if r.source in provenance_counts else "estimated"
        provenance_counts[src] += 1

        room_payload = {
            "id": r.id,
            "room_code": r.room_code,
            "name": r.name,
            "building": r.building,
            "building_id": r.building_id,
            "floor": r.floor,
            "floor_id": r.floor_id,
            "capacity": r.capacity,
            "room_type": r.room_type,
            "x_pos": r.x_pos,
            "y_pos": r.y_pos,
            "wing": r.wing,
            "width_units": r.width_units,
            "depth_units": r.depth_units,
            "source": src,
            "source_ref": r.source_ref,
            "source_date": r.source_date,
            "equipment": sorted(eq_by_room.get(r.id, [])),
            "supported_subjects": r.supported_subjects_json or [],
            "is_available": r.is_available,
            "unavailable_reason": (
                r.unavailable_reason
                or block_reasons.get((r.id, day, period))
                if is_slot_blocked
                else None
            ),
            "status": computed_status,
            "departments": depts,
            "used_hours": used_hours,
            "utilization_pct": utilization_pct,
            "current_allocation": {
                "course_code": current_alloc.course.course_code if current_alloc.course else "",
                "course_name": current_alloc.course.name if current_alloc.course else "",
                "department": current_alloc.course.department if current_alloc.course else "",
                "batch_code": current_alloc.batch.batch_code if current_alloc.batch else "",
                "batch_strength": current_alloc.batch.strength if current_alloc.batch else 0,
                "faculty_name": current_alloc.faculty.name if current_alloc.faculty else "",
                "period_label": PERIOD_LABELS.get(period, f"P{period}"),
                "is_changed": current_alloc.is_changed,
            } if current_alloc else None,
            "next_session": next_session,
            "next_available_slot": next_available_slot,
            "weekly_matrix": weekly_matrix,
        }

        b_st = building_stats[r.building]
        b_st["total"] += 1
        b_st[computed_status] += 1
        b_st["used_hours"] += used_hours

        if building and building != "ALL" and r.building != building:
            continue
        if floor is not None and floor != -1 and r.floor != floor:
            continue
        if department and department != "ALL" and department not in depts:
            continue
        if room_type and room_type != "ALL" and r.room_type != room_type:
            continue
        if status_filter and status_filter != "ALL" and computed_status != status_filter:
            continue

        status_counts[computed_status] += 1
        computed_rooms.append(room_payload)

    buildings_payload = []
    for b in buildings_rows:
        b_floors = [
            {
                "id": f.id,
                "floor_number": f.floor_number,
                "label": f.label,
                "corridor_label": f.corridor_label,
                "svg_width": f.svg_width,
                "svg_height": f.svg_height,
                "source": f.source,
            }
            for f in floors_rows if f.building_id == b.id
        ]
        st = building_stats[b.name]
        cap_hours = max(1, st["total"] * 40)
        b_src = b.source if b.source in provenance_counts else "estimated"
        buildings_payload.append({
            "id": b.id,
            "code": b.code,
            "name": b.name,
            "short_name": b.short_name,
            "description": b.description,
            "wing_layout": b.wing_layout,
            "site_x": b.site_x,
            "site_y": b.site_y,
            "site_z": b.site_z,
            "footprint_w": b.footprint_w,
            "footprint_d": b.footprint_d,
            "floor_height": b.floor_height,
            "schematic_floors": b.schematic_floors,
            "roof_type": b.roof_type,
            "facade_color": b.facade_color,
            "roof_color": b.roof_color,
            "window_density": b.window_density,
            "source": b_src,
            "source_ref": b.source_ref,
            "source_date": b.source_date,
            "floors": b_floors,
            "stats": {
                **st,
                "utilization_pct": round((st["used_hours"] / cap_hours) * 100, 1),
            },
        })

    heatmap = [
        {
            "day": DAYS[d_idx],
            "day_index": d_idx,
            "periods": [
                {"period": p, "occupied_rooms": period_counts.get((d_idx, p), 0)}
                for p in PERIODS
            ],
        }
        for d_idx in range(5)
    ]

    all_depts = sorted({d for ds in room_depts.values() for d in ds})

    # Estimated campus exterior zones (green lawns, internal roads, sports zone)
    campus_zones = [
        {"id": "green-courtyard", "kind": "green", "label": "Central Academic Lawn", "x": 0, "z": 1, "w": 22, "d": 10, "source": "estimated"},
        {"id": "green-west", "kind": "green", "label": "West Palm Grove", "x": -35, "z": 2, "w": 12, "d": 28, "source": "estimated"},
        {"id": "green-east", "kind": "green", "label": "East Garden Buffer", "x": 34, "z": 2, "w": 12, "d": 28, "source": "estimated"},
        {"id": "green-south", "kind": "green", "label": "South Perimeter Park", "x": 0, "z": 27, "w": 66, "d": 8, "source": "estimated"},
        {"id": "sports-quad", "kind": "sports", "label": "Athletics & Recreation Court", "x": 27, "z": 15, "w": 16, "d": 11, "source": "estimated"},
        {"id": "road-main", "kind": "road", "label": "Main Campus Spine Road", "x": 0, "z": -1, "w": 76, "d": 4.2, "source": "estimated"},
        {"id": "road-north", "kind": "road", "label": "North Academic Drive", "x": 0, "z": -24, "w": 76, "d": 3.6, "source": "estimated"},
    ]

    return {
        "workspace": workspace,
        "day": day,
        "day_name": DAYS[day],
        "period": period,
        "period_label": PERIOD_LABELS.get(period, f"P{period}"),
        "geometry_notice": (
            "RMKCET-inspired schematic digital twin — geometry is estimated and editable"
            if workspace == "demo"
            else "Real Institution Workspace — geometry provenance tracked per entity"
        ),
        "provenance_summary": provenance_counts,
        "selected_version": {
            "id": selected_version.id,
            "version_number": selected_version.version_number,
            "label": selected_version.label,
            "solver_status": selected_version.solver_status,
            "is_active": selected_version.is_active,
        } if selected_version else None,
        "available_versions": [
            {
                "id": v.id,
                "version_number": v.version_number,
                "label": v.label,
                "solver_status": v.solver_status,
                "is_active": v.is_active,
            }
            for v in versions
        ],
        "buildings": buildings_payload,
        "campus_zones": campus_zones,
        "rooms": computed_rooms,
        "summary": status_counts,
        "departments": all_depts,
        "slot_heatmap": heatmap,
    }
