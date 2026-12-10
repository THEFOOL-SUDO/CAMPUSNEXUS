import threading
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.models import (
    AcademicYear,
    Allocation,
    Batch,
    BatchCalendar,
    CalendarEvent,
    CalendarException,
    Course,
    DAYS,
    Department,
    Faculty,
    Notification,
    PERIODS,
    PERIOD_LABELS,
    Room,
    ScheduleException,
    Semester,
    Session,
    TimetableVersion,
    WorkingDayPattern,
)


def _parse_date(val: str) -> date:
    return datetime.strptime(val, "%Y-%m-%d").date()


_CALENDAR_SEED_LOCK = threading.Lock()


def _ensure_demo_departments_and_cohorts(db: DBSession, ay: AcademicYear) -> None:
    odd = db.query(Semester).filter(Semester.academic_year_id == ay.id).order_by(Semester.id.asc()).first()
    dept_defs = [
        ("CSE", "Computer Science & Engineering", "Dr. Aravind Ramanathan"),
        ("AI&DS", "Artificial Intelligence & Data Science", "Dr. Priya Dharshini"),
        ("ECE", "Electronics & Communication Engineering", "Dr. Senthil Nathan"),
        ("IT", "Information Technology", "Dr. Kavitha Devi"),
        ("MECH", "Mechanical Engineering", "Dr. Muruganandam"),
        ("S&H", "Science & Humanities", "Dr. Lakshmi Narayanan"),
    ]
    changed = False
    for code, dname, hod in dept_defs:
        if not db.query(Department).filter(Department.workspace == "demo", Department.code == code).first():
            db.add(Department(code=code, name=dname, hod_name=hod, workspace="demo", is_synthetic=True))
            changed = True

    if db.query(BatchCalendar).filter(BatchCalendar.workspace == "demo").count() == 0:
        for yr_num, yr_label in [(1, "First Year"), (2, "Second Year"), (3, "Third Year"), (4, "Fourth Year")]:
            dept_code = "S&H" if yr_num == 1 else "CSE"
            matched_batch = db.query(Batch).filter(Batch.workspace == "demo", Batch.year == yr_num).first()
            db.add(
                BatchCalendar(
                    academic_year_id=ay.id,
                    semester_id=odd.id if odd else None,
                    year_of_study=yr_num,
                    department=matched_batch.department if matched_batch else dept_code,
                    batch_id=matched_batch.id if matched_batch else None,
                    title=f"{yr_label} Academic Calendar ({ay.code})",
                    start_date=odd.start_date if odd else ay.start_date,
                    end_date=odd.end_date if odd else ay.end_date,
                    working_days_json=[0, 1, 2, 3, 4],
                    is_active=True,
                    workspace="demo",
                    is_synthetic=True,
                )
            )
        changed = True
    if changed:
        db.commit()


def ensure_demo_calendar_seeded(db: DBSession, workspace: str) -> None:
    """Seed clearly labelled synthetic Academic Year & Calendar Events ONLY for Demo workspace."""
    if workspace != "demo":
        return
    with _CALENDAR_SEED_LOCK:
        existing_ay = db.query(AcademicYear).filter(AcademicYear.workspace == "demo").first()
        if existing_ay:
            try:
                _ensure_demo_departments_and_cohorts(db, existing_ay)
            except IntegrityError:
                db.rollback()
            return
        try:
            _seed_demo_calendar_inner(db)
        except IntegrityError:
            db.rollback()


def _seed_demo_calendar_inner(db: DBSession) -> None:

    ay = AcademicYear(
        code="AY-2026-27-DEMO",
        name="Academic Year 2026–2027 (Synthetic Demo)",
        start_date="2026-07-01",
        end_date="2027-05-31",
        is_active=True,
        workspace="demo",
        is_synthetic=True,
    )
    db.add(ay)
    db.flush()

    odd = Semester(
        academic_year_id=ay.id,
        code="SEM-ODD-2026",
        name="Odd Semester (Jul – Dec 2026)",
        parity="odd",
        start_date="2026-07-15",
        end_date="2026-12-18",
        is_active=True,
        workspace="demo",
    )
    even = Semester(
        academic_year_id=ay.id,
        code="SEM-EVEN-2027",
        name="Even Semester (Jan – May 2027)",
        parity="even",
        start_date="2027-01-06",
        end_date="2027-05-20",
        is_active=False,
        workspace="demo",
    )
    db.add_all([odd, even])
    db.flush()

    pattern = WorkingDayPattern(
        academic_year_id=ay.id,
        semester_id=odd.id,
        name="Standard 5-Day Engineering Pattern (Mon–Fri, 8 Periods)",
        working_days_json=[0, 1, 2, 3, 4],
        periods_per_day=8,
        period_timings_json=dict(PERIOD_LABELS),
        department=None,
        workspace="demo",
    )
    db.add(pattern)

    seed_events = [
        CalendarEvent(
            academic_year_id=ay.id,
            semester_id=odd.id,
            title="Synthetic Demo: Internal Assessment Cycle I",
            category="internal_assessment",
            start_date="2026-09-14",
            end_date="2026-09-16",
            is_full_day=False,
            affected_periods_json=[1, 2],
            blocks_regular_classes=True,
            notes="MorningPeriods P1–P2 reserved for CIA-I assessments (synthetic demo).",
            workspace="demo",
            is_synthetic=True,
            created_by="System Demo Seed",
        ),
        CalendarEvent(
            academic_year_id=ay.id,
            semester_id=odd.id,
            title="Synthetic Demo: Institutional Holiday — Founders Day",
            category="institutional_holiday",
            start_date="2026-10-02",
            end_date="2026-10-02",
            is_full_day=True,
            affected_periods_json=list(PERIODS),
            blocks_regular_classes=True,
            notes="Full-day holiday; regular classes suspended (synthetic demo).",
            workspace="demo",
            is_synthetic=True,
            created_by="System Demo Seed",
        ),
        CalendarEvent(
            academic_year_id=ay.id,
            semester_id=odd.id,
            title="Synthetic Demo: Special Working Saturday (Follows Tuesday)",
            category="special_working_day",
            start_date="2026-10-10",
            end_date="2026-10-10",
            is_full_day=True,
            affected_periods_json=list(PERIODS),
            blocks_regular_classes=False,
            follows_weekday_pattern=1,  # Tuesday pattern
            notes="Compensatory Saturday teaching following Tuesday weekly grid.",
            workspace="demo",
            is_synthetic=True,
            created_by="System Demo Seed",
        ),
        CalendarEvent(
            academic_year_id=ay.id,
            semester_id=odd.id,
            title="Synthetic Demo: National AI & Robotics Symposium",
            category="technical_event",
            start_date="2026-11-06",
            end_date="2026-11-06",
            is_full_day=False,
            affected_periods_json=[5, 6, 7, 8],
            department="CSE",
            blocks_regular_classes=False,
            notes="Afternoon symposium for CSE batches (synthetic demo).",
            workspace="demo",
            is_synthetic=True,
            created_by="System Demo Seed",
        ),
        CalendarEvent(
            academic_year_id=ay.id,
            semester_id=odd.id,
            title="Synthetic Demo: End-Semester Theory Examinations",
            category="examination",
            start_date="2026-12-07",
            end_date="2026-12-18",
            is_full_day=True,
            affected_periods_json=list(PERIODS),
            blocks_regular_classes=True,
            notes="Examination block; regular weekly classes suspended (synthetic demo).",
            workspace="demo",
            is_synthetic=True,
            created_by="System Demo Seed",
        ),
    ]
    db.add_all(seed_events)
    db.flush()
    _ensure_demo_departments_and_cohorts(db, ay)
    db.commit()


def _serialize_year(ay: AcademicYear) -> Dict[str, Any]:
    return {
        "id": ay.id,
        "code": ay.code,
        "name": ay.name,
        "start_date": ay.start_date,
        "end_date": ay.end_date,
        "is_active": ay.is_active,
        "workspace": ay.workspace,
        "is_synthetic": ay.is_synthetic,
        "semesters": [
            {
                "id": s.id,
                "academic_year_id": s.academic_year_id,
                "code": s.code,
                "name": s.name,
                "parity": s.parity,
                "start_date": s.start_date,
                "end_date": s.end_date,
                "is_active": s.is_active,
            }
            for s in sorted(ay.semesters, key=lambda x: x.start_date)
        ],
    }


def _serialize_event(ev: CalendarEvent) -> Dict[str, Any]:
    return {
        "id": ev.id,
        "academic_year_id": ev.academic_year_id,
        "semester_id": ev.semester_id,
        "title": ev.title,
        "category": ev.category,
        "start_date": ev.start_date,
        "end_date": ev.end_date,
        "is_full_day": ev.is_full_day,
        "affected_periods": ev.affected_periods_json or list(PERIODS),
        "recurrence_rule": ev.recurrence_rule,
        "department": ev.department,
        "year_of_study": ev.year_of_study,
        "batch_calendar_id": ev.batch_calendar_id,
        "is_shared_holiday": ev.is_shared_holiday,
        "affected_batch_ids": ev.affected_batch_ids_json or [],
        "affected_room_ids": ev.affected_room_ids_json or [],
        "blocks_regular_classes": ev.blocks_regular_classes,
        "follows_weekday_pattern": ev.follows_weekday_pattern,
        "notes": ev.notes,
        "version_tag": ev.version_tag,
        "workspace": ev.workspace,
        "is_synthetic": ev.is_synthetic,
        "created_by": ev.created_by,
        "exceptions": [
            {
                "id": ex.id,
                "exception_date": ex.exception_date,
                "action": ex.action,
                "replacement_date": ex.replacement_date,
                "override_periods": ex.override_periods_json or [],
                "reason": ex.reason,
            }
            for ex in sorted(ev.exceptions, key=lambda x: x.exception_date)
        ],
    }


def _event_applies_to_date(ev: CalendarEvent, target: date) -> Tuple[bool, Optional[CalendarException], List[int]]:
    t_str = target.strftime("%Y-%m-%d")
    ex_by_date = {ex.exception_date: ex for ex in ev.exceptions}
    matched_ex = ex_by_date.get(t_str)

    # Check if another date was rescheduled TO this target date
    for ex in ev.exceptions:
        if ex.action == "reschedule_date" and ex.replacement_date == t_str:
            periods = ex.override_periods_json or ev.affected_periods_json or list(PERIODS)
            return True, ex, periods

    if matched_ex and matched_ex.action in ("skip", "reschedule_date"):
        return False, matched_ex, []

    s_date = _parse_date(ev.start_date)
    e_date = _parse_date(ev.end_date)
    if target < s_date or target > e_date:
        return False, None, []

    applies = True
    if ev.recurrence_rule == "WEEKLY":
        applies = target.weekday() == s_date.weekday()
    elif ev.recurrence_rule == "MONTHLY":
        applies = target.day == s_date.day

    if not applies:
        return False, None, []

    if matched_ex and matched_ex.action == "override_periods":
        return True, matched_ex, (matched_ex.override_periods_json or list(PERIODS))
    return True, matched_ex, (ev.affected_periods_json or list(PERIODS))


def get_effective_schedule_for_date(
    db: DBSession,
    date_str: str,
    workspace: str = "demo",
    version_id: Optional[int] = None,
    department: Optional[str] = None,
    batch_id: Optional[int] = None,
    faculty_id: Optional[int] = None,
    year_of_study: Optional[int] = None,
) -> Dict[str, Any]:
    ensure_demo_calendar_seeded(db, workspace)
    target = _parse_date(date_str)
    weekday_idx = target.weekday()  # Mon=0 .. Sun=6
    weekday_names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

    target_batch_obj = db.query(Batch).filter(Batch.id == batch_id, Batch.workspace == workspace).first() if batch_id else None
    eff_year_of_study = year_of_study or (target_batch_obj.year if target_batch_obj else None)

    active_year = (
        db.query(AcademicYear)
        .filter(AcademicYear.workspace == workspace, AcademicYear.is_active == True)  # noqa: E712
        .first()
    )
    pattern = (
        db.query(WorkingDayPattern)
        .filter(WorkingDayPattern.workspace == workspace)
        .order_by(WorkingDayPattern.id.desc())
        .first()
    )
    working_days = set(pattern.working_days_json if pattern else [0, 1, 2, 3, 4])

    all_events = db.query(CalendarEvent).filter(CalendarEvent.workspace == workspace).all()
    active_events: List[Dict[str, Any]] = []
    exceptions_applied: List[Dict[str, Any]] = []
    special_pattern_day: Optional[int] = None
    full_day_blocked = False
    blocked_reason: Optional[str] = None
    blocked_periods: Set[int] = set()
    blocked_room_periods: Set[Tuple[int, int]] = set()
    blocked_dept_periods: Set[Tuple[str, int]] = set()
    blocked_batch_periods: Set[Tuple[int, int]] = set()
    blocked_year_periods: Set[Tuple[int, int]] = set()

    for ev in all_events:
        if eff_year_of_study and ev.year_of_study and ev.year_of_study != eff_year_of_study and not ev.is_shared_holiday:
            continue
        if batch_id and ev.affected_batch_ids_json and batch_id not in ev.affected_batch_ids_json and not ev.is_shared_holiday:
            continue
        applies, ex, periods = _event_applies_to_date(ev, target)
        if ex:
            exceptions_applied.append({
                "event_id": ev.id,
                "event_title": ev.title,
                "action": ex.action,
                "exception_date": ex.exception_date,
                "reason": ex.reason,
            })
        if not applies:
            continue

        ev_dict = _serialize_event(ev)
        ev_dict["effective_periods"] = periods
        active_events.append(ev_dict)

        if ev.category == "special_working_day" and ev.follows_weekday_pattern is not None:
            special_pattern_day = ev.follows_weekday_pattern

        if ev.blocks_regular_classes:
            if not ev.department and not ev.affected_room_ids_json and not ev.affected_batch_ids_json and not ev.year_of_study:
                if ev.is_full_day and set(periods) >= set(PERIODS):
                    full_day_blocked = True
                    blocked_reason = f"{ev.title} ({ev.category.replace('_', ' ')})"
                else:
                    blocked_periods.update(periods)
            else:
                for rid in (ev.affected_room_ids_json or []):
                    for p in periods:
                        blocked_room_periods.add((rid, p))
                for bid in (ev.affected_batch_ids_json or []):
                    for p in periods:
                        blocked_batch_periods.add((bid, p))
                if ev.year_of_study:
                    for p in periods:
                        blocked_year_periods.add((ev.year_of_study, p))
                if ev.department:
                    for p in periods:
                        blocked_dept_periods.add((ev.department, p))

    effective_day = special_pattern_day if special_pattern_day is not None else weekday_idx
    is_working_day = (effective_day in working_days or special_pattern_day is not None) and not full_day_blocked

    # Resolve TimetableVersion
    if version_id:
        ver = (
            db.query(TimetableVersion)
            .filter(TimetableVersion.id == version_id, TimetableVersion.workspace == workspace)
            .first()
        )
    else:
        ver = (
            db.query(TimetableVersion)
            .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
            .order_by(TimetableVersion.version_number.desc())
            .first()
        )

    scheduled_sessions: List[Dict[str, Any]] = []
    suspended_sessions: List[Dict[str, Any]] = []

    if ver and (effective_day in range(len(DAYS))):
        rooms = {r.id: r for r in db.query(Room).filter(Room.workspace == workspace).all()}
        batches = {b.id: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
        courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
        faculty_map = {f.id: f for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()}

        date_exceptions = {
            ex.session_id: ex
            for ex in db.query(ScheduleException)
            .filter(ScheduleException.workspace == workspace, ScheduleException.date == date_str)
            .all()
        }

        allocs = (
            db.query(Allocation)
            .filter(Allocation.version_id == ver.id, Allocation.day == effective_day)
            .order_by(Allocation.period.asc(), Allocation.room_id.asc())
            .all()
        )
        for a in allocs:
            course = courses.get(a.course_id)
            batch = batches.get(a.batch_id)
            fac = faculty_map.get(a.faculty_id)
            room = rooms.get(a.room_id)
            exc = date_exceptions.get(a.session_id)
            eff_faculty_id = exc.new_faculty_id if (exc and exc.new_faculty_id) else a.faculty_id
            eff_room_id = exc.new_room_id if (exc and exc.new_room_id) else a.room_id
            eff_fac = faculty_map.get(eff_faculty_id) or fac
            eff_room = rooms.get(eff_room_id) or room

            if department and department != "ALL" and (not course or course.department != department):
                continue
            if batch_id and a.batch_id != batch_id:
                continue
            if year_of_study and (not batch or batch.year != year_of_study):
                continue
            if faculty_id and eff_faculty_id != faculty_id and a.faculty_id != faculty_id:
                continue

            is_suspended = (
                full_day_blocked
                or not is_working_day
                or a.period in blocked_periods
                or (eff_room_id, a.period) in blocked_room_periods
                or (a.batch_id, a.period) in blocked_batch_periods
                or (batch is not None and (batch.year, a.period) in blocked_year_periods)
                or (course is not None and (course.department, a.period) in blocked_dept_periods)
                or (exc is not None and exc.exception_type == "cancelled")
            )
            item = {
                "allocation_id": a.id,
                "session_id": a.session_id,
                "course_id": a.course_id,
                "course_code": course.course_code if course else None,
                "course_name": course.name if course else None,
                "department": course.department if course else None,
                "batch_id": a.batch_id,
                "batch_code": batch.batch_code if batch else None,
                "year_of_study": batch.year if batch else None,
                "faculty_id": eff_faculty_id,
                "faculty_name": eff_fac.name if eff_fac else None,
                "original_faculty_name": fac.name if (exc and exc.new_faculty_id and fac) else None,
                "room_id": eff_room_id,
                "room_code": eff_room.room_code if eff_room else None,
                "room_name": eff_room.name if eff_room else None,
                "original_room_code": room.room_code if (exc and exc.new_room_id and room) else None,
                "room_type": eff_room.room_type if eff_room else None,
                "period": a.period,
                "period_label": PERIOD_LABELS.get(a.period, f"P{a.period}"),
                "change_type": exc.exception_type if exc else ("rescheduled" if a.is_changed else "baseline"),
                "change_reason": exc.reason if exc else a.change_reason,
                "is_substitute": bool(exc and exc.exception_type == "substitute"),
                "suspended": is_suspended,
                "suspension_reason": (
                    exc.reason
                    if (exc and exc.exception_type == "cancelled")
                    else (
                        blocked_reason
                        if full_day_blocked
                        else ("Blocked by calendar rule" if is_suspended else None)
                    )
                ),
            }
            if is_suspended:
                suspended_sessions.append(item)
            else:
                scheduled_sessions.append(item)

    if full_day_blocked:
        status_banner = f"Regular classes suspended — {blocked_reason}"
    elif special_pattern_day is not None:
        status_banner = f"Special Working Day — following {DAYS[special_pattern_day]} timetable pattern"
    elif not is_working_day:
        status_banner = f"Non-teaching day ({weekday_names[weekday_idx]})"
    elif blocked_periods or blocked_room_periods:
        status_banner = "Working Day with partial calendar restrictions applied"
    else:
        status_banner = f"Regular Teaching Day ({DAYS[effective_day]} schedule)"

    return {
        "date": date_str,
        "workspace": workspace,
        "academic_year": active_year.name if active_year else None,
        "calendar_weekday": weekday_names[weekday_idx],
        "effective_weekday": DAYS[effective_day] if 0 <= effective_day < len(DAYS) else None,
        "effective_day_index": effective_day if 0 <= effective_day < len(DAYS) else None,
        "is_working_day": is_working_day,
        "is_special_working_day": special_pattern_day is not None,
        "status_banner": status_banner,
        "version_number": ver.version_number if ver else None,
        "events": active_events,
        "exceptions_applied": exceptions_applied,
        "blocked_periods": sorted(blocked_periods),
        "scheduled_sessions": scheduled_sessions,
        "suspended_sessions": suspended_sessions,
    }


def preview_calendar_impact(
    db: DBSession,
    start_date: str,
    end_date: str,
    blocks_regular_classes: bool,
    affected_periods: List[int],
    affected_room_ids: List[int],
    department: Optional[str],
    workspace: str = "demo",
) -> Dict[str, Any]:
    s_date = _parse_date(start_date)
    e_date = _parse_date(end_date)
    ver = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
        .order_by(TimetableVersion.version_number.desc())
        .first()
    )
    if not ver or not blocks_regular_classes:
        return {
            "impacted_days": 0,
            "impacted_sessions_count": 0,
            "impacted_sessions": [],
            "recommendation": "No regular sessions blocked by this calendar configuration.",
        }

    courses = {c.id: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
    rooms = {r.id: r for r in db.query(Room).filter(Room.workspace == workspace).all()}
    batches = {b.id: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
    allocs = db.query(Allocation).filter(Allocation.version_id == ver.id).all()
    p_set = set(affected_periods or PERIODS)
    r_set = set(affected_room_ids or [])

    impacted: List[Dict[str, Any]] = []
    cur = s_date
    days_checked = 0
    while cur <= e_date and days_checked < 31:
        wd = cur.weekday()
        if 0 <= wd < len(DAYS):
            for a in allocs:
                if a.day != wd or a.period not in p_set:
                    continue
                if r_set and a.room_id not in r_set:
                    continue
                c = courses.get(a.course_id)
                if department and (not c or c.department != department):
                    continue
                rm = rooms.get(a.room_id)
                bt = batches.get(a.batch_id)
                impacted.append({
                    "date": cur.strftime("%Y-%m-%d"),
                    "day_name": DAYS[wd],
                    "period": a.period,
                    "course_code": c.course_code if c else None,
                    "department": c.department if c else None,
                    "batch_code": bt.batch_code if bt else None,
                    "room_code": rm.room_code if rm else None,
                })
        cur += timedelta(days=1)
        days_checked += 1

    return {
        "impacted_days": days_checked,
        "impacted_sessions_count": len(impacted),
        "impacted_sessions": impacted[:40],
        "recommendation": (
            f"{len(impacted)} active timetable session(s) intersect this calendar block. Consider generating a compensating reschedule proposal or special working day."
            if impacted
            else "Zero active sessions intersect this calendar event."
        ),
    }


def extract_calendar_solver_blocks(
    db: DBSession,
    workspace: str,
    academic_year_id: Optional[int] = None,
    semester_id: Optional[int] = None,
) -> Tuple[Set[int], Dict[int, Set[Tuple[int, int]]]]:
    """
    Derive global period blocks and room-slot blocks from Academic Calendar events
    with `recurrence_rule == 'WEEKLY'` or room-specific calendar reservations.
    """
    q = db.query(CalendarEvent).filter(
        CalendarEvent.workspace == workspace,
        CalendarEvent.blocks_regular_classes == True,  # noqa: E712
    )
    if academic_year_id:
        q = q.filter(CalendarEvent.academic_year_id == academic_year_id)
    if semester_id:
        q = q.filter(CalendarEvent.semester_id == semester_id)

    global_periods: Set[int] = set()
    room_blocks: Dict[int, Set[Tuple[int, int]]] = {}
    for ev in q.all():
        if ev.recurrence_rule == "WEEKLY":
            wd = _parse_date(ev.start_date).weekday()
            if 0 <= wd < len(DAYS):
                if ev.affected_room_ids_json:
                    for rid in ev.affected_room_ids_json:
                        room_blocks.setdefault(rid, set()).update((wd, p) for p in (ev.affected_periods_json or PERIODS))
                elif not ev.department:
                    global_periods.update(ev.affected_periods_json or [])
    return global_periods, room_blocks


def compute_planning_readiness(db: DBSession, workspace: str) -> Dict[str, Any]:
    ensure_demo_calendar_seeded(db, workspace)
    years = db.query(AcademicYear).filter(AcademicYear.workspace == workspace).all()
    semesters = db.query(Semester).filter(Semester.workspace == workspace).all()
    patterns = db.query(WorkingDayPattern).filter(WorkingDayPattern.workspace == workspace).all()
    events = db.query(CalendarEvent).filter(CalendarEvent.workspace == workspace).all()
    rooms = db.query(Room).filter(Room.workspace == workspace).all()
    faculty = db.query(Faculty).filter(Faculty.workspace == workspace).all()
    batches = db.query(Batch).filter(Batch.workspace == workspace).all()
    courses = db.query(Course).filter(Course.workspace == workspace).all()
    sessions = db.query(Session).filter(Session.workspace == workspace).all()
    active_ver = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True)  # noqa: E712
        .order_by(TimetableVersion.version_number.desc())
        .first()
    )

    unlinked_courses = [
        {"course_code": c.course_code, "name": c.name, "department": c.department}
        for c in courses
        if not c.faculty_links or not (c.assigned_batch_ids_json or c.batch_id)
    ]

    steps = [
        {"step": 1, "key": "academic_year", "title": "Configure Academic Year", "ready": len(years) > 0, "count": len(years), "route": "/calendar"},
        {"step": 2, "key": "semesters", "title": "Define Odd & Even Semesters", "ready": len(semesters) > 0, "count": len(semesters), "route": "/calendar"},
        {"step": 3, "key": "working_pattern", "title": "Set Working Days & Period Grid", "ready": len(patterns) > 0, "count": len(patterns), "route": "/calendar"},
        {"step": 4, "key": "calendar_events", "title": "Mark Holidays, Exams & Events", "ready": len(events) > 0, "count": len(events), "route": "/calendar"},
        {"step": 5, "key": "infrastructure", "title": "Verify Classrooms & Laboratories", "ready": len(rooms) > 0, "count": len(rooms), "route": "/resources"},
        {"step": 6, "key": "faculty_batches", "title": "Verify Faculty & Student Batches", "ready": len(faculty) > 0 and len(batches) > 0, "count": len(faculty) + len(batches), "route": "/faculty"},
        {"step": 7, "key": "curriculum_links", "title": "Check Course-Faculty-Batch Completeness", "ready": len(courses) > 0 and len(unlinked_courses) == 0, "count": len(courses), "route": "/courses"},
        {"step": 8, "key": "session_derivation", "title": "Derive Required Weekly Sessions", "ready": len(sessions) > 0, "count": len(sessions), "route": "/courses"},
        {"step": 9, "key": "cpsat_optimize", "title": "Run Calendar-Aware CP-SAT Optimizer", "ready": active_ver is not None and active_ver.validation_passed, "count": active_ver.allocated_count if active_ver else 0, "route": "/scheduler"},
        {"step": 10, "key": "publish_monitor", "title": "Studio Review, Publish & Live Digital Twin", "ready": active_ver is not None and active_ver.is_active, "count": active_ver.version_number if active_ver else 0, "route": "/digital-twin"},
    ]

    return {
        "workspace": workspace,
        "ready_steps": sum(1 for s in steps if s["ready"]),
        "total_steps": len(steps),
        "steps": steps,
        "missing_curriculum_links": unlinked_courses,
        "active_version": {
            "id": active_ver.id,
            "version_number": active_ver.version_number,
            "label": active_ver.label,
            "solver_status": active_ver.solver_status,
            "allocated_count": active_ver.allocated_count,
        } if active_ver else None,
    }
