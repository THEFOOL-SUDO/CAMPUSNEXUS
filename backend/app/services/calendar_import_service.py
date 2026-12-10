import csv
import re
import zipfile
from datetime import date, datetime, timedelta
from io import BytesIO, StringIO
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
import xlrd
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.models import (
    AcademicYear,
    CalendarEvent,
    DAYS,
    Notification,
    PERIODS,
    PERIOD_LABELS,
    Semester,
    WorkingDayPattern,
)
from app.services.calendar_service import preview_calendar_impact
from app.services.import_service import (
    ALLOWED_EXTENSIONS,
    MAX_DECOMPRESSED_BYTES,
    MAX_UPLOAD_BYTES,
    sanitize_cell,
)

DATE_COL_ALIASES = [
    "date", "start_date", "event_date", "from_date", "holiday_date", "dt", "calendar_date"
]
END_DATE_COL_ALIASES = ["end_date", "to_date", "till_date"]
TITLE_COL_ALIASES = [
    "title", "event", "event_name", "event_title", "particulars", "activity",
    "holiday_name", "description", "remarks", "name", "occasion"
]
CATEGORY_COL_ALIASES = ["category", "type", "event_type", "kind", "classification", "status"]
WORKING_COL_ALIASES = [
    "working_status", "day_order", "follows_weekday", "follows_weekday_pattern",
    "blocks_regular_classes", "blocks_classes", "is_holiday", "working_day"
]
DEPT_COL_ALIASES = ["department", "dept", "branch", "scope"]
NOTES_COL_ALIASES = ["notes", "details", "remarks", "comment", "comments"]

WEEKDAY_TEXT_MAP = {
    "monday": 0, "mon": 0, "day 1": 0, "day-1": 0, "day order 1": 0,
    "tuesday": 1, "tue": 1, "day 2": 1, "day-2": 1, "day order 2": 1,
    "wednesday": 2, "wed": 2, "day 3": 2, "day-3": 2, "day order 3": 2,
    "thursday": 3, "thu": 3, "day 4": 3, "day-4": 3, "day order 4": 3,
    "friday": 4, "fri": 4, "day 5": 4, "day-5": 4, "day order 5": 4,
}


def _normalize_date_value(raw: Any, datemode: Optional[int] = None) -> Optional[str]:
    """Convert Excel dates, datetime strings, DD-MM-YYYY, DD/MM/YYYY, or YYYY-MM-DD into YYYY-MM-DD."""
    if raw is None or raw == "":
        return None
    if isinstance(raw, datetime):
        return raw.strftime("%Y-%m-%d")
    if isinstance(raw, date):
        return raw.strftime("%Y-%m-%d")
    if isinstance(raw, (int, float)) and datemode is not None and raw > 20000:
        try:
            dt = xlrd.xldate_as_datetime(raw, datemode)
            return dt.strftime("%Y-%m-%d")
        except Exception:
            pass
    if isinstance(raw, (int, float)) and 20000 < raw < 80000:
        # Excel serial number (1900 epoch)
        try:
            dt = datetime(1899, 12, 30) + timedelta(days=int(raw))
            return dt.strftime("%Y-%m-%d")
        except Exception:
            pass

    s = sanitize_cell(raw)
    if not s:
        return None
    # Handle "2026-10-02 00:00:00"
    if re.match(r"^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}", s):
        return s[:10]
    for fmt in (
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%d.%m.%Y",
        "%Y/%m/%d",
        "%d-%b-%Y",
        "%d %b %Y",
        "%d-%B-%Y",
        "%d %B %Y",
        "%b %d, %Y",
        "%B %d, %Y",
        "%m/%d/%Y",
    ):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _read_calendar_sheets(filename: str, content: bytes) -> Dict[str, Dict[str, Any]]:
    if len(content) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise ValueError(f"File exceeds 5 MB upload safety ceiling ({len(content)} bytes).")

    lower = filename.lower()
    if not any(lower.endswith(ext) for ext in ALLOWED_EXTENSIONS):
        raise ValueError("Unsupported file type. Upload .xlsx, .xls, or .csv.")

    sheets: Dict[str, Dict[str, Any]] = {}

    if lower.endswith(".csv"):
        text = content.decode("utf-8-sig", errors="replace")
        rows_raw = list(csv.reader(StringIO(text)))
        if not rows_raw:
            raise ValueError("CSV file has no rows.")
        headers = [sanitize_cell(h) for h in rows_raw[0]]
        clean_headers = [h for h in headers if h]
        rows = []
        for idx, r in enumerate(rows_raw[1:], start=2):
            if not any(str(c).strip() for c in r):
                continue
            row_obj: Dict[str, Any] = {
                headers[ci]: (r[ci] if ci < len(r) else "")
                for ci in range(len(headers))
                if headers[ci]
            }
            row_obj["__row_num__"] = idx
            rows.append(row_obj)
        sheets["CSV Calendar"] = {"headers": clean_headers, "rows": rows, "datemode": None}
        return sheets

    if lower.endswith(".xlsx"):
        try:
            with zipfile.ZipFile(BytesIO(content)) as zf:
                total_size = sum(info.file_size for info in zf.infolist())
                if total_size > MAX_DECOMPRESSED_BYTES:
                    raise ValueError("Decompressed .xlsx content exceeds 30 MB safety limit.")
        except zipfile.BadZipFile as exc:
            raise ValueError("Invalid or corrupt .xlsx archive.") from exc

        wb = openpyxl.load_workbook(BytesIO(content), read_only=True, data_only=True)
        try:
            for sname in wb.sheetnames:
                if sname.lower().strip() == "instructions":
                    continue
                ws = wb[sname]
                it = ws.iter_rows(values_only=True)
                header_row = None
                start_row_idx = 1
                # Scan first 10 rows to find actual header row (handles title banners in college Excel sheets!)
                for r_idx in range(1, 11):
                    try:
                        candidate = next(it)
                    except StopIteration:
                        break
                    non_empty = [sanitize_cell(c) for c in (candidate or []) if c is not None and str(c).strip()]
                    if len(non_empty) >= 2 and any(
                        any(alias in c.lower().replace(" ", "_") for alias in DATE_COL_ALIASES + TITLE_COL_ALIASES)
                        for c in non_empty
                    ):
                        header_row = [sanitize_cell(c) for c in candidate]
                        start_row_idx = r_idx + 1
                        break

                if not header_row:
                    continue
                clean_headers = [h for h in header_row if h]
                rows = []
                for offset, raw_row in enumerate(it):
                    if not raw_row or not any(c is not None and str(c).strip() for c in raw_row):
                        continue
                    row_obj: Dict[str, Any] = {}
                    for ci, h in enumerate(header_row):
                        if h:
                            row_obj[h] = raw_row[ci] if ci < len(raw_row) else ""
                    row_obj["__row_num__"] = start_row_idx + offset
                    rows.append(row_obj)
                if rows:
                    sheets[sname] = {"headers": clean_headers, "rows": rows, "datemode": None}
        finally:
            wb.close()
        return sheets

    # Legacy .xls
    book = xlrd.open_workbook(file_contents=content)
    for sname in book.sheet_names():
        if sname.lower().strip() == "instructions":
            continue
        sh = book.sheet_by_name(sname)
        if sh.nrows < 2:
            continue
        header_row = [sanitize_cell(sh.cell_value(0, c)) for c in range(sh.ncols)]
        clean_headers = [h for h in header_row if h]
        rows = []
        for r_idx in range(1, sh.nrows):
            vals = [sh.cell_value(r_idx, c) for c in range(sh.ncols)]
            if not any(str(v).strip() for v in vals):
                continue
            row_obj: Dict[str, Any] = {
                header_row[c]: vals[c]
                for c in range(sh.ncols)
                if header_row[c]
            }
            row_obj["__row_num__"] = r_idx + 1
            rows.append(row_obj)
        if rows:
            sheets[sname] = {"headers": clean_headers, "rows": rows, "datemode": book.datemode}
    return sheets


def _auto_detect_mapping(headers: List[str]) -> Dict[str, str]:
    norm = {h.lower().strip().replace(" ", "_").replace("-", "_"): h for h in headers}
    mapping: Dict[str, str] = {}
    for canonical, aliases in (
        ("start_date", DATE_COL_ALIASES),
        ("end_date", END_DATE_COL_ALIASES),
        ("title", TITLE_COL_ALIASES),
        ("category", CATEGORY_COL_ALIASES),
        ("working_hint", WORKING_COL_ALIASES),
        ("department", DEPT_COL_ALIASES),
        ("notes", NOTES_COL_ALIASES),
    ):
        for al in aliases:
            if al in norm:
                mapping[canonical] = norm[al]
                break
        if canonical not in mapping:
            for k, orig in norm.items():
                if any(al in k for al in aliases):
                    mapping[canonical] = orig
                    break
    return mapping


def _classify_row(
    title: str,
    raw_cat: str,
    raw_work: str,
    start_date_str: str,
    notes: str,
) -> Tuple[str, bool, Optional[int], bool, List[int]]:
    """
    Intelligently classify a calendar row into institutional category,
    blocks_regular_classes, optional follows_weekday_pattern (0..4), is_full_day, and periods.
    """
    blob = f"{title} {raw_cat} {raw_work} {notes}".lower()
    cat_norm = raw_cat.lower().strip().replace(" ", "_")

    # Detect special Saturday / weekday pattern override first
    follows_day: Optional[int] = None
    for kw, d_idx in WEEKDAY_TEXT_MAP.items():
        if f"follow {kw}" in blob or f"follows {kw}" in blob or f"{kw} order" in blob or f"timetable: {kw}" in blob:
            follows_day = d_idx
            break

    allowed_cats = {
        "working_day", "public_holiday", "institutional_holiday", "examination",
        "internal_assessment", "cultural_event", "technical_event", "workshop",
        "placement", "faculty_development", "special_working_day", "vacation",
    }

    dt_obj = datetime.strptime(start_date_str, "%Y-%m-%d").date()
    is_weekend = dt_obj.weekday() >= 5

    if cat_norm in allowed_cats:
        category = cat_norm
    elif follows_day is not None or "special working" in blob or "compensatory" in blob or (is_weekend and "working" in blob):
        category = "special_working_day"
        if follows_day is None:
            follows_day = 0  # default Monday pattern if compensatory working day lacks weekday hint
    elif any(k in blob for k in ("end sem", "end-sem", "university exam", "semester exam", "model exam", "practical exam", "examination")):
        category = "examination"
    elif any(k in blob for k in ("cia", "internal assessment", "mid sem", "unit test", "cat-1", "cat-2", "cat 1", "cat 2", "ia-1", "ia-2")):
        category = "internal_assessment"
    elif any(k in blob for k in ("vacation", "semester break", "summer break", "winter break")):
        category = "vacation"
    elif any(k in blob for k in ("republic day", "independence day", "gandhi", "pongal", "diwali", "deepavali", "christmas", "eid", "bakrid", "ayudha", "vinayagar", "may day", "new year", "govt holiday", "government holiday", "public holiday")):
        category = "public_holiday"
    elif any(k in blob for k in ("holiday", "no class", "closed", "declared off", "leave")):
        category = "institutional_holiday"
    elif any(k in blob for k in ("fdp", "faculty development")):
        category = "faculty_development"
    elif any(k in blob for k in ("placement", "campus drive", "recruitment")):
        category = "placement"
    elif any(k in blob for k in ("symposium", "hackathon", "tech fest", "technical", "coding", "conference")):
        category = "technical_event"
    elif any(k in blob for k in ("workshop", "seminar", "guest lecture", "training")):
        category = "workshop"
    elif any(k in blob for k in ("cultural", "sports", "annual day", "college day", "hostel day", "freshers", "graduation")):
        category = "cultural_event"
    else:
        category = "working_day"

    # Determine whether regular classes are blocked
    work_lower = raw_work.lower().strip()
    if work_lower in ("true", "1", "yes", "y", "block", "blocked", "holiday"):
        blocks = True
    elif work_lower in ("false", "0", "no", "n", "working", "regular"):
        blocks = False
    else:
        blocks = category in (
            "public_holiday",
            "institutional_holiday",
            "examination",
            "internal_assessment",
            "vacation",
        )

    if category == "special_working_day":
        blocks = False

    # Partial day detection for CIA / afternoon events
    is_full_day = True
    periods = list(PERIODS)
    if "forenoon" in blob or "morning" in blob:
        is_full_day = False
        periods = [1, 2, 3, 4]
    elif "afternoon" in blob or "post lunch" in blob:
        is_full_day = False
        periods = [5, 6, 7, 8]

    return category, blocks, follows_day, is_full_day, periods


def analyze_calendar_workbook(
    db: DBSession,
    filename: str,
    content: bytes,
    workspace: str,
) -> Dict[str, Any]:
    sheets = _read_calendar_sheets(filename, content)
    if not sheets:
        raise ValueError("No recognizable calendar sheets found. Include headers such as Date and Title / Particulars.")

    preview_events: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []
    all_dates: List[str] = []
    category_counts: Dict[str, int] = {}

    for sname, sdata in sheets.items():
        headers = sdata["headers"]
        mapping = _auto_detect_mapping(headers)
        datemode = sdata.get("datemode")

        if "start_date" not in mapping or "title" not in mapping:
            errors.append({
                "sheet": sname,
                "row": 1,
                "message": f"Sheet '{sname}' missing Date or Title/Particulars column. Found headers: {', '.join(headers)}",
            })
            continue

        for row in sdata["rows"]:
            r_num = row.get("__row_num__", 0)
            s_dt = _normalize_date_value(row.get(mapping["start_date"]), datemode=datemode)
            e_dt = _normalize_date_value(row.get(mapping.get("end_date", "")), datemode=datemode) or s_dt
            title = sanitize_cell(row.get(mapping["title"], ""))
            raw_cat = sanitize_cell(row.get(mapping.get("category", ""), ""))
            raw_work = sanitize_cell(row.get(mapping.get("working_hint", ""), ""))
            dept = sanitize_cell(row.get(mapping.get("department", ""), "")) or None
            notes = sanitize_cell(row.get(mapping.get("notes", ""), ""))

            if not s_dt:
                errors.append({"sheet": sname, "row": r_num, "message": f"Could not parse date '{row.get(mapping['start_date'])}'"})
                continue
            if not title:
                # Skip plain working rows that only have date+day and empty event title cleanly, or treat working day hint
                if raw_cat or raw_work:
                    title = raw_cat or raw_work
                else:
                    continue
            if e_dt < s_dt:
                e_dt = s_dt

            category, blocks, follows_day, is_full_day, periods = _classify_row(
                title=title, raw_cat=raw_cat, raw_work=raw_work, start_date_str=s_dt, notes=notes
            )

            # Skip redundant "Working Day" filler lines in day-by-day calendars unless it carries a special notice
            if category == "working_day" and title.lower().strip() in ("working day", "regular class", "classes"):
                all_dates.extend([s_dt, e_dt])
                continue

            all_dates.extend([s_dt, e_dt])
            category_counts[category] = category_counts.get(category, 0) + 1
            preview_events.append({
                "sheet": sname,
                "row": r_num,
                "title": title,
                "category": category,
                "start_date": s_dt,
                "end_date": e_dt,
                "is_full_day": is_full_day,
                "affected_periods": periods,
                "department": dept if dept and dept.upper() != "ALL" else None,
                "blocks_regular_classes": blocks,
                "follows_weekday_pattern": follows_day,
                "notes": notes or f"Imported from {filename} ({sname})",
            })

    if not preview_events and not all_dates:
        raise ValueError("No valid calendar dates or events could be extracted from this file.")

    min_date = min(all_dates)
    max_date = max(all_dates)
    yr_start = min_date[:4]
    yr_end_short = str(int(max_date[:4]))[-2:]
    ay_code = f"AY-{yr_start}-{yr_end_short}-{'DEMO' if workspace == 'demo' else 'INST'}"
    ay_name = f"Academic Year {yr_start}–{max_date[:4]} ({'Demo' if workspace == 'demo' else 'RMKCET Imported'})"

    # Plan semesters cleanly based on actual span
    d_min = datetime.strptime(min_date, "%Y-%m-%d").date()
    d_max = datetime.strptime(max_date, "%Y-%m-%d").date()
    span_days = (d_max - d_min).days
    proposed_semesters = []
    if span_days > 170:
        mid = d_min + timedelta(days=span_days // 2)
        proposed_semesters = [
            {
                "code": f"SEM-ODD-{yr_start}",
                "name": f"Odd Semester ({min_date} – {mid.strftime('%Y-%m-%d')})",
                "parity": "odd",
                "start_date": min_date,
                "end_date": mid.strftime("%Y-%m-%d"),
                "is_active": True,
            },
            {
                "code": f"SEM-EVEN-{max_date[:4]}",
                "name": f"Even Semester ({(mid + timedelta(days=1)).strftime('%Y-%m-%d')} – {max_date})",
                "parity": "even",
                "start_date": (mid + timedelta(days=1)).strftime("%Y-%m-%d"),
                "end_date": max_date,
                "is_active": False,
            },
        ]
    else:
        parity = "odd" if d_min.month >= 6 else "even"
        proposed_semesters = [
            {
                "code": f"SEM-{parity.upper()}-{yr_start}",
                "name": f"{'Odd' if parity == 'odd' else 'Even'} Semester ({min_date} – {max_date})",
                "parity": parity,
                "start_date": min_date,
                "end_date": max_date,
                "is_active": True,
            }
        ]

    # Count unique blocked vs instruction days across span
    blocked_dates = set()
    special_working_dates = set()
    for ev in preview_events:
        cur = datetime.strptime(ev["start_date"], "%Y-%m-%d").date()
        end_d = datetime.strptime(ev["end_date"], "%Y-%m-%d").date()
        while cur <= end_d:
            if ev["blocks_regular_classes"] and ev["is_full_day"]:
                blocked_dates.add(cur.strftime("%Y-%m-%d"))
            if ev["category"] == "special_working_day":
                special_working_dates.add(cur.strftime("%Y-%m-%d"))
            cur += timedelta(days=1)

    total_weekdays = 0
    cur = d_min
    while cur <= d_max and (cur - d_min).days <= 380:
        if cur.weekday() < 5:
            total_weekdays += 1
        cur += timedelta(days=1)
    est_instruction_days = max(0, total_weekdays - len(blocked_dates) + len(special_working_dates))

    # Calculate active timetable collisions for blocking events (first 30 blocking events)
    total_impacted_sessions = 0
    for ev in [e for e in preview_events if e["blocks_regular_classes"]][:25]:
        imp = preview_calendar_impact(
            db,
            start_date=ev["start_date"],
            end_date=ev["end_date"],
            blocks_regular_classes=True,
            affected_periods=ev["affected_periods"],
            affected_room_ids=[],
            department=ev["department"],
            workspace=workspace,
        )
        total_impacted_sessions += imp.get("impacted_sessions_count", 0)

    return {
        "filename": filename,
        "workspace": workspace,
        "sheets_analyzed": list(sheets.keys()),
        "detected_academic_year": {
            "code": ay_code,
            "name": ay_name,
            "start_date": min_date,
            "end_date": max_date,
        },
        "proposed_semesters": proposed_semesters,
        "summary": {
            "planned_events": len(preview_events),
            "holidays": category_counts.get("public_holiday", 0) + category_counts.get("institutional_holiday", 0),
            "examinations": category_counts.get("examination", 0),
            "assessments": category_counts.get("internal_assessment", 0),
            "special_working_days": category_counts.get("special_working_day", 0),
            "campus_events": (
                category_counts.get("cultural_event", 0)
                + category_counts.get("technical_event", 0)
                + category_counts.get("workshop", 0)
                + category_counts.get("placement", 0)
                + category_counts.get("faculty_development", 0)
            ),
            "estimated_instruction_days": est_instruction_days,
            "blocked_dates_count": len(blocked_dates),
            "impacted_active_sessions": total_impacted_sessions,
            "error_rows": len(errors),
        },
        "preview_events": preview_events,
        "errors": errors,
    }


def commit_analyzed_calendar(
    db: DBSession,
    plan: Dict[str, Any],
    replace_existing_year_events: bool,
    workspace: str,
    actor_name: str,
) -> Dict[str, Any]:
    ay_spec = plan["detected_academic_year"]
    code = ay_spec["code"].strip()

    # Deactivate other years in active workspace
    for existing in db.query(AcademicYear).filter(AcademicYear.workspace == workspace).all():
        existing.is_active = False

    ay = (
        db.query(AcademicYear)
        .filter(AcademicYear.workspace == workspace, AcademicYear.code == code)
        .first()
    )
    if ay:
        ay.name = ay_spec["name"]
        ay.start_date = ay_spec["start_date"]
        ay.end_date = ay_spec["end_date"]
        ay.is_active = True
        if replace_existing_year_events:
            db.query(CalendarEvent).filter(
                CalendarEvent.academic_year_id == ay.id, CalendarEvent.workspace == workspace
            ).delete()
    else:
        ay = AcademicYear(
            code=code,
            name=ay_spec["name"],
            start_date=ay_spec["start_date"],
            end_date=ay_spec["end_date"],
            is_active=True,
            workspace=workspace,
            is_synthetic=(workspace == "demo"),
        )
        db.add(ay)
    db.flush()

    created_sem_ids: List[int] = []
    for s_spec in plan.get("proposed_semesters", []):
        sem = (
            db.query(Semester)
            .filter(Semester.academic_year_id == ay.id, Semester.code == s_spec["code"])
            .first()
        )
        if not sem:
            sem = Semester(
                academic_year_id=ay.id,
                code=s_spec["code"],
                name=s_spec["name"],
                parity=s_spec.get("parity", "odd"),
                start_date=s_spec["start_date"],
                end_date=s_spec["end_date"],
                is_active=bool(s_spec.get("is_active", False)),
                workspace=workspace,
            )
            db.add(sem)
            db.flush()
        created_sem_ids.append(sem.id)

    if db.query(WorkingDayPattern).filter(WorkingDayPattern.academic_year_id == ay.id).count() == 0:
        db.add(
            WorkingDayPattern(
                academic_year_id=ay.id,
                semester_id=created_sem_ids[0] if created_sem_ids else None,
                name="Standard 5-Day Pattern (Mon–Fri, 8 Periods)",
                working_days_json=[0, 1, 2, 3, 4],
                periods_per_day=8,
                period_timings_json=dict(PERIOD_LABELS),
                workspace=workspace,
            )
        )

    default_sem_id = created_sem_ids[0] if created_sem_ids else None
    created_count = 0
    for ev in plan.get("preview_events", []):
        db.add(
            CalendarEvent(
                academic_year_id=ay.id,
                semester_id=default_sem_id,
                title=ev["title"][:160],
                category=ev["category"],
                start_date=ev["start_date"],
                end_date=ev["end_date"],
                is_full_day=bool(ev.get("is_full_day", True)),
                affected_periods_json=ev.get("affected_periods") or list(PERIODS),
                department=ev.get("department"),
                blocks_regular_classes=bool(ev.get("blocks_regular_classes", False)),
                follows_weekday_pattern=ev.get("follows_weekday_pattern"),
                notes=ev.get("notes", ""),
                workspace=workspace,
                is_synthetic=(workspace == "demo"),
                created_by=actor_name,
            )
        )
        created_count += 1

    record_audit(
        db,
        action="IMPORT_ACADEMIC_CALENDAR_PLAN",
        entity_type="academic_year",
        entity_id=ay.id,
        actor=actor_name,
        summary=f"Analyzed & planned {ay.name} from '{plan.get('filename', 'Excel')}' ({created_count} events)",
        workspace=workspace,
    )
    db.add(
        Notification(
            workspace=workspace,
            title=f"Academic Calendar Planned ({created_count} Events)",
            message=f"{ay.name} imported from {plan.get('filename', 'Excel')} by {actor_name}.",
            category="calendar",
            deep_link="/calendar",
        )
    )
    db.commit()
    return {
        "committed": True,
        "academic_year_id": ay.id,
        "academic_year_name": ay.name,
        "start_date": ay.start_date,
        "end_date": ay.end_date,
        "events_created": created_count,
    }


def build_calendar_template_xlsx() -> bytes:
    wb = openpyxl.Workbook()
    ws_inst = wb.active
    ws_inst.title = "Instructions"
    ws_inst.append(["CAMPUSNEXUS Academic Calendar Excel Analyzer Template", "Details"])
    ws_inst.append(["Supported Files", ".xlsx, .xls, or .csv (up to 5 MB)"])
    ws_inst.append(["Auto-Analyzed Columns", "Date (or Start Date), End Date (optional), Title / Particulars, Category (optional), Working Status / Day Order, Department, Notes"])
    ws_inst.append(["Auto Classification", "Holidays, CIA/Assessments, End-Sem Exams, Special Working Saturdays (e.g. 'Follows Tuesday'), Workshops, Placements, Cultural Events"])

    ws_cal = wb.create_sheet("AcademicCalendar")
    ws_cal.append(["Date", "End Date", "Particulars", "Category", "Working Status", "Department", "Notes"])
    ws_cal.append(["2026-07-15", "2026-07-15", "Odd Semester Reopening & Induction", "working_day", "Regular", "ALL", "Classes commence"])
    ws_cal.append(["2026-08-15", "2026-08-15", "Independence Day", "public_holiday", "Holiday", "ALL", "Public Holiday"])
    ws_cal.append(["2026-09-14", "2026-09-16", "CIA-I Internal Assessment (Morning)", "internal_assessment", "Blocked Forenoon", "ALL", "Periods 1-4 reserved"])
    ws_cal.append(["2026-10-10", "2026-10-10", "Compensatory Working Saturday (Follows Tuesday)", "special_working_day", "Follows Tuesday", "ALL", "Runs Tuesday timetable"])
    ws_cal.append(["2026-11-06", "2026-11-06", "Department Technical Symposium", "technical_event", "Regular", "CSE", "Afternoon event"])
    ws_cal.append(["2026-12-07", "2026-12-18", "End-Semester University Examinations", "examination", "Blocked", "ALL", "Regular classes suspended"])

    buf = BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()
