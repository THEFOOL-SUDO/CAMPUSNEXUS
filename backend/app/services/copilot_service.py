from datetime import datetime
from typing import Any, Dict, List

from sqlalchemy.orm import Session as DBSession

from app.config import get_settings
from app.models import (
    AcademicYear,
    Allocation,
    CalendarEvent,
    DAYS,
    Disruption,
    PERIODS,
    Room,
    RoomEquipment,
    TimetableVersion,
)
from app.services.analytics_service import (
    compute_faculty_workload,
    compute_utilization_analytics,
)
from app.services.timetable_service import get_active_version


def _next_working_day_index() -> int:
    # Mon=0 .. Sun=6; working days are 0..4
    wd = datetime.now().weekday()
    nxt = (wd + 1) % 7
    return nxt if nxt <= 4 else 0


def _build_grounded_snapshot(db: DBSession) -> Dict[str, Any]:
    active = get_active_version(db)
    util = compute_utilization_analytics(db)
    workload = compute_faculty_workload(db)
    latest_disruption = db.query(Disruption).order_by(Disruption.id.desc()).first()
    latest_failed = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.solver_status.in_(["INFEASIBLE", "UNKNOWN"]))
        .order_by(TimetableVersion.id.desc())
        .first()
    )
    latest_reschedule = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.parent_version_id.isnot(None))
        .order_by(TimetableVersion.id.desc())
        .first()
    )

    rooms = db.query(Room).order_by(Room.room_code.asc()).all()
    allocs = (
        db.query(Allocation).filter(Allocation.version_id == active.id).all() if active else []
    )
    occupied_by_room_day: Dict[int, Dict[int, List[int]]] = {}
    for a in allocs:
        occupied_by_room_day.setdefault(a.room_id, {}).setdefault(a.day, []).append(a.period)

    tomorrow_idx = _next_working_day_index()
    avail_classrooms_tomorrow = []
    avail_labs = []
    for r in rooms:
        eq_names = [
            link.equipment.name
            for link in db.query(RoomEquipment).filter(RoomEquipment.room_id == r.id).all()
            if link.equipment
        ]
        used_tomorrow = sorted(occupied_by_room_day.get(r.id, {}).get(tomorrow_idx, []))
        free_tomorrow = [p for p in PERIODS if p not in used_tomorrow]
        if r.is_available and r.room_type != "laboratory" and free_tomorrow:
            avail_classrooms_tomorrow.append({
                "room_code": r.room_code,
                "name": r.name,
                "building": r.building,
                "capacity": r.capacity,
                "free_periods_tomorrow": free_tomorrow,
            })
        if r.is_available and r.room_type == "laboratory":
            used_total = sum(len(v) for v in occupied_by_room_day.get(r.id, {}).values())
            avail_labs.append({
                "room_code": r.room_code,
                "name": r.name,
                "capacity": r.capacity,
                "equipment": eq_names,
                "free_periods_tomorrow": free_tomorrow,
                "weekly_free_slots": 40 - used_total,
            })

    top_faculty = sorted(workload["faculty"], key=lambda x: x["assigned_hours"], reverse=True)[:5]

    return {
        "active_version": {
            "version_number": active.version_number,
            "label": active.label,
            "solver_status": active.solver_status,
            "allocated_count": active.allocated_count,
            "hard_violations": active.hard_violations,
            "explanation": active.explanation_json,
        } if active else None,
        "tomorrow_day": DAYS[tomorrow_idx],
        "available_classrooms_tomorrow": avail_classrooms_tomorrow[:10],
        "available_classrooms_tomorrow_count": len(avail_classrooms_tomorrow),
        "available_labs": avail_labs,
        "top_workload_faculty": top_faculty,
        "utilization_summary": util["summary"],
        "underutilized_rooms": util["underutilized_rooms"][:8],
        "recommendations": util["recommendations"],
        "latest_disruption": {
            "id": latest_disruption.id,
            "title": latest_disruption.title,
            "resource_label": latest_disruption.resource_label,
            "reason": latest_disruption.reason,
            "status": latest_disruption.status,
            "affected_sessions_count": latest_disruption.affected_sessions_count,
        } if latest_disruption else None,
        "latest_reschedule": {
            "version_number": latest_reschedule.version_number,
            "solver_status": latest_reschedule.solver_status,
            "status": latest_reschedule.status,
            "explanation": latest_reschedule.explanation_json,
        } if latest_reschedule else None,
        "latest_failed": {
            "version_number": latest_failed.version_number,
            "solver_status": latest_failed.solver_status,
            "explanation": latest_failed.explanation_json,
        } if latest_failed else None,
        "calendar_years": [
            {"code": y.code, "name": y.name, "start_date": y.start_date, "end_date": y.end_date}
            for y in db.query(AcademicYear).filter(AcademicYear.is_active == True).all()  # noqa: E712
        ],
        "calendar_events": [
            {
                "title": ev.title,
                "category": ev.category,
                "start_date": ev.start_date,
                "end_date": ev.end_date,
                "blocks_regular_classes": ev.blocks_regular_classes,
            }
            for ev in db.query(CalendarEvent).order_by(CalendarEvent.start_date.asc()).limit(10).all()
        ],
    }


def _deterministic_reply(message: str, snap: Dict[str, Any]) -> Dict[str, Any]:
    q = message.lower().strip()
    actions: List[Dict[str, Any]] = []
    active = snap["active_version"]

    # 0. Academic Calendar & Holiday / Exam awareness
    if any(k in q for k in ("holiday", "calendar", "exam", "semester", "academic year", "special working")):
        yrs = snap.get("calendar_years", [])
        evs = snap.get("calendar_events", [])
        lines = [
            f"**Academic Calendar Status ({yrs[0]['name'] if yrs else 'No active year configured'}):**"
        ]
        for ev in evs[:6]:
            blk = " [Blocks Regular Classes]" if ev["blocks_regular_classes"] else ""
            lines.append(f"- **{ev['title']}** ({ev['start_date']} → {ev['end_date']}, `{ev['category']}`){blk}")
        return {
            "reply": "\n".join(lines),
            "actions": [
                {"label": "Open Academic Calendar", "type": "navigate", "route": "/calendar"},
                {"label": "Open 10-Step Planning", "type": "navigate", "route": "/planning"},
            ],
            "grounded_facts": {"calendar_years": yrs, "calendar_events": evs},
        }

    # 1. Why rescheduled / explain emergency rescheduling
    if any(k in q for k in ("reschedul", "disruption", "why was", "moved", "maintenance", "cse lab 01")):
        resch = snap["latest_reschedule"]
        dis = snap["latest_disruption"]
        if not dis and not resch:
            return {
                "reply": (
                    "No disruptions or emergency rescheduling runs have been recorded yet. "
                    "You can log a disruption (such as marking CSE Lab 01 unavailable for maintenance) "
                    "on the Emergency Rescheduling page."
                ),
                "actions": [{"label": "Open Emergency Rescheduling", "type": "navigate", "route": "/rescheduling"}],
                "grounded_facts": {"disruptions": 0},
            }

        lines = []
        if dis:
            lines.append(
                f"**Latest Disruption:** {dis['title']} ({dis['resource_label']}) — "
                f"Reason: *{dis['reason']}*. Status: `{dis['status']}`, impacting {dis['affected_sessions_count']} session(s)."
            )
        if resch:
            exp = resch.get("explanation") or {}
            if resch["solver_status"] in ("OPTIMAL", "FEASIBLE"):
                changed = exp.get("changed_details", [])
                lines.append(
                    f"**Rescheduling Result (v{resch['version_number']}, {resch['solver_status']}):** "
                    f"{exp.get('changed_sessions_count', len(changed))} session(s) were relocated while preserving "
                    f"{exp.get('preserved_sessions_count', 0)} unaffected session(s) in their original rooms and slots."
                )
                for ch in changed[:6]:
                    lines.append(
                        f"- `{ch['session_code']}` ({ch['course']}, {ch['batch']}): moved from **{ch['from']}** → **{ch['to']}**"
                    )
            else:
                reasons = exp.get("infeasibility_reasons", [])
                lines.append(
                    f"**Rescheduling Status ({resch['solver_status']}):** Optimization could not produce a valid schedule. "
                    "The previous active timetable was safely preserved without modification."
                )
                for r in reasons[:4]:
                    lines.append(f"- {r}")

        actions.append({"label": "Inspect Before & After Diff", "type": "navigate", "route": "/rescheduling"})
        actions.append({"label": "View Audit History", "type": "navigate", "route": "/reports"})
        return {
            "reply": "\n".join(lines),
            "actions": actions,
            "grounded_facts": {"disruption": dis, "reschedule": resch},
        }

    # 2. Infeasible / failure explanation
    if any(k in q for k in ("infeasible", "fail", "cannot schedule", "conflict", "error")):
        failed = snap["latest_failed"]
        if failed:
            reasons = (failed.get("explanation") or {}).get("infeasibility_reasons", [])
            lines = [
                f"**Infeasible Run Detected (v{failed['version_number']} — {failed['solver_status']}):**",
                "The active timetable was **not overwritten**.",
            ]
            for r in reasons:
                lines.append(f"- {r}")
            return {
                "reply": "\n".join(lines),
                "actions": [{"label": "Review Resources & Availability", "type": "navigate", "route": "/resources"}],
                "grounded_facts": {"failed_version": failed},
            }

    # 3. Available computer laboratory
    if any(k in q for k in ("lab", "laboratory", "computer lab")):
        labs = [
            l for l in snap["available_labs"]
            if "High-Spec PCs" in l["equipment"] or "CSE" in l["name"] or "AI" in l["name"]
        ]
        if not labs:
            return {
                "reply": "No computer laboratories are currently marked available in the campus inventory.",
                "actions": [{"label": "Open Campus Digital Twin", "type": "navigate", "route": "/digital-twin"}],
                "grounded_facts": {"available_labs": []},
            }
        lines = [f"**Available Computer Laboratories ({len(labs)} operational):**"]
        for l in labs:
            eq_str = ", ".join(l["equipment"][:4])
            lines.append(
                f"- **{l['name']}** (`{l['room_code']}`, Cap {l['capacity']}): "
                f"{l['weekly_free_slots']}/40 weekly slots open; free {snap['tomorrow_day']} periods: {l['free_periods_tomorrow']}. Equipment: {eq_str}"
            )
        actions.append({"label": "Locate on Digital Twin", "type": "navigate", "route": "/digital-twin"})
        return {
            "reply": "\n".join(lines),
            "actions": actions,
            "grounded_facts": {"available_labs": labs},
        }

    # 4. Available classrooms tomorrow
    if any(k in q for k in ("classroom", "classrooms", "room available", "available tomorrow", "free room")):
        cls_list = snap["available_classrooms_tomorrow"]
        lines = [
            f"**Available Classrooms on {snap['tomorrow_day']} ({snap['available_classrooms_tomorrow_count']} classrooms have open periods):**"
        ]
        for r in cls_list[:8]:
            lines.append(
                f"- **{r['name']}** (`{r['room_code']}`, {r['building']}, Cap {r['capacity']}): "
                f"Free periods {r['free_periods_tomorrow']}"
            )
        actions.append({"label": "Open Room Inventory", "type": "navigate", "route": "/resources"})
        actions.append({"label": "View Campus Digital Twin", "type": "navigate", "route": "/digital-twin"})
        return {
            "reply": "\n".join(lines),
            "actions": actions,
            "grounded_facts": {"tomorrow": snap["tomorrow_day"], "count": snap["available_classrooms_tomorrow_count"]},
        }

    # 5. Highest faculty workload
    if any(k in q for k in ("workload", "faculty", "busiest", "highest", "load")):
        top = snap["top_workload_faculty"]
        if not active:
            return {
                "reply": "No active timetable is currently published, so faculty teaching hours are 0. Generate a timetable first to calculate workload distribution.",
                "actions": [{"label": "Generate Timetable", "type": "navigate", "route": "/scheduler"}],
                "grounded_facts": {},
            }
        lines = ["**Faculty with Highest Scheduled Weekly Workload (Active Timetable):**"]
        for f in top:
            lines.append(
                f"- **{f['name']}** ({f['department']}, `{f['faculty_code']}`): "
                f"**{f['assigned_hours']} / {f['max_workload']} hrs** ({f['utilization_pct']}% of max)"
            )
        actions.append({"label": "View Faculty Directory", "type": "navigate", "route": "/faculty"})
        actions.append({"label": "Workload Analytics", "type": "navigate", "route": "/analytics"})
        return {
            "reply": "\n".join(lines),
            "actions": actions,
            "grounded_facts": {"top_faculty": top},
        }

    # 6. Underutilized rooms
    if any(k in q for k in ("underutil", "unused", "idle room", "empty room")):
        under = snap["underutilized_rooms"]
        lines = [f"**Underutilized Rooms (<15% weekly slot occupancy — {len(under)} shown):**"]
        for u in under[:8]:
            lines.append(
                f"- **{u['name']}** ({u['room_type']}, Cap {u['capacity']}): "
                f"{u['used_hours']}/{u['available_hours']} hrs used (**{u['utilization_pct']}%**), {u['unused_hours']} hrs open"
            )
        actions.append({"label": "Open Resource Intelligence", "type": "navigate", "route": "/analytics"})
        return {
            "reply": "\n".join(lines),
            "actions": actions,
            "grounded_facts": {"underutilized_rooms": under},
        }

    # 7. Suggest improvements
    if any(k in q for k in ("improve", "suggest", "recommend", "optimize", "better")):
        summary = snap["utilization_summary"]
        recs = snap["recommendations"]
        lines = [
            f"**Timetable Optimization Insights (Active Version: {'v' + str(active['version_number']) if active else 'None'}):**",
            f"- Classroom Utilization: **{summary['classroom_utilization_pct']}%** | Lab Utilization: **{summary['lab_utilization_pct']}%** | Seat Utilization: **{summary['seat_utilization_pct']}%**",
        ]
        for rec in recs:
            lines.append(f"- **{rec['title']}:** {rec['detail']}")
        actions.append({"label": "Tune Solver Weights", "type": "navigate", "route": "/scheduler"})
        return {
            "reply": "\n".join(lines),
            "actions": actions,
            "grounded_facts": {"summary": summary, "recommendations": recs},
        }

    # Default grounded overview
    summary = snap["utilization_summary"]
    lines = [
        "**CAMPUSNEXUS Grounded Status Summary:**",
        f"- Active Timetable: {'v' + str(active['version_number']) + ' (' + active['solver_status'] + ', ' + str(active['allocated_count']) + ' sessions, 0 hard violations)' if active else 'None generated yet'}",
        f"- Infrastructure: {summary['available_classrooms']}/{summary['total_classrooms']} classrooms & {summary['available_labs']}/{summary['total_labs']} labs online",
        f"- Classroom Utilization: {summary['classroom_utilization_pct']}% | Lab Utilization: {summary['lab_utilization_pct']}%",
        "",
        "Try asking: *Which classrooms are available tomorrow?*, *Find an available computer laboratory*, *Show faculty with the highest workload*, *Why was this class rescheduled?*, or *Which rooms are underutilized?*",
    ]
    return {
        "reply": "\n".join(lines),
        "actions": [{"label": "Open Timetable", "type": "navigate", "route": "/timetable"}],
        "grounded_facts": {"summary": summary},
    }


def ask_copilot(
    db: DBSession,
    message: str,
    history: List[Dict[str, str]] = None,
) -> Dict[str, Any]:
    settings = get_settings()
    snap = _build_grounded_snapshot(db)
    fallback_res = _deterministic_reply(message, snap)

    if settings.gemini_configured:
        try:
            from google import genai  # type: ignore

            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            system_prompt = (
                "You are the CAMPUSNEXUS AI Campus Copilot. Answer strictly using the verified SQLite campus snapshot below. "
                "Never invent rooms, sessions, or numbers not present in the snapshot. Do not claim to execute direct database edits; "
                "remind the user that schedule changes pass through OR-Tools CP-SAT and backend validation.\n\n"
                f"VERIFIED CAMPUS SNAPSHOT:\n{snap}"
            )
            response = client.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=f"{system_prompt}\n\nUser Question: {message}",
            )
            text = (response.text or "").strip()
            if text:
                return {
                    "mode": "gemini_live",
                    "model": settings.GEMINI_MODEL,
                    "fallback_notice": None,
                    "reply": text,
                    "actions": fallback_res["actions"],
                    "grounded_facts": fallback_res["grounded_facts"],
                }
        except Exception as exc:
            return {
                "mode": "deterministic_fallback",
                "model": "deterministic-intent-engine",
                "fallback_notice": f"Gemini API call failed ({type(exc).__name__}); using verified database-grounded fallback.",
                **fallback_res,
            }

    return {
        "mode": "deterministic_fallback",
        "model": "deterministic-intent-engine",
        "fallback_notice": "GEMINI_API_KEY not configured server-side — running in verified database-grounded fallback mode.",
        **fallback_res,
    }
