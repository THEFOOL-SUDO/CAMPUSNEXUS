import csv
import re
import uuid
import zipfile
from datetime import datetime, timezone
from io import BytesIO, StringIO
from typing import Any, Dict, List, Optional, Set, Tuple

import openpyxl
import xlrd
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.models import (
    AcademicYear,
    Batch,
    Building,
    CalendarEvent,
    Course,
    Faculty,
    FacultyCourse,
    Floor,
    ImportBatch,
    PERIODS,
    Room,
    RoomEquipment,
    Equipment,
)
from app.services.session_sync import sync_sessions_for_course

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB upload ceiling
MAX_DECOMPRESSED_BYTES = 30 * 1024 * 1024  # zip-bomb safety ceiling
ALLOWED_EXTENSIONS = (".xlsx", ".xls", ".csv")

ENTITY_SCHEMAS: Dict[str, Dict[str, Any]] = {
    "rooms": {
        "required": ["room_code", "name", "capacity"],
        "optional": ["building", "floor", "room_type", "equipment", "wing", "x_pos", "y_pos"],
        "aliases": {
            "room_code": ["room_code", "code", "room_id", "id"],
            "name": ["name", "room_name", "title"],
            "building": ["building", "block", "building_name"],
            "floor": ["floor", "floor_no", "level"],
            "capacity": ["capacity", "seats", "seating_capacity"],
            "room_type": ["room_type", "type", "category"],
            "equipment": ["equipment", "equipment_list", "facilities"],
            "wing": ["wing", "zone"],
            "x_pos": ["x_pos", "x"],
            "y_pos": ["y_pos", "y"],
        },
    },
    "faculty": {
        "required": ["faculty_code", "name", "department"],
        "optional": ["email", "specialization", "max_workload"],
        "aliases": {
            "faculty_code": ["faculty_code", "emp_id", "faculty_id", "code"],
            "name": ["name", "faculty_name", "full_name"],
            "email": ["email", "email_id", "mail"],
            "department": ["department", "dept"],
            "specialization": ["specialization", "domain", "area"],
            "max_workload": ["max_workload", "max_hours", "workload_limit"],
        },
    },
    "batches": {
        "required": ["batch_code", "name", "department", "strength"],
        "optional": ["year"],
        "aliases": {
            "batch_code": ["batch_code", "section_code", "batch_id", "code"],
            "name": ["name", "batch_name", "section"],
            "department": ["department", "dept"],
            "year": ["year", "semester_year"],
            "strength": ["strength", "student_count", "size", "headcount"],
        },
    },
    "courses": {
        "required": ["course_code", "name", "department", "weekly_hours"],
        "optional": ["required_room_type", "required_equipment", "batch_codes", "faculty_codes"],
        "aliases": {
            "course_code": ["course_code", "subject_code", "code"],
            "name": ["name", "course_name", "subject_name", "title"],
            "department": ["department", "dept"],
            "weekly_hours": ["weekly_hours", "hours", "periods_per_week"],
            "required_room_type": ["required_room_type", "room_type", "venue_type"],
            "required_equipment": ["required_equipment", "equipment"],
            "batch_codes": ["batch_codes", "batches", "batch_code"],
            "faculty_codes": ["faculty_codes", "faculty", "faculty_code"],
        },
    },
    "calendar_events": {
        "required": ["title", "category", "start_date", "end_date"],
        "optional": ["blocks_regular_classes", "department", "notes"],
        "aliases": {
            "title": ["title", "event_title", "holiday_name", "name"],
            "category": ["category", "type", "event_type"],
            "start_date": ["start_date", "date", "from_date"],
            "end_date": ["end_date", "to_date"],
            "blocks_regular_classes": ["blocks_regular_classes", "blocks_classes", "is_holiday"],
            "department": ["department", "dept"],
            "notes": ["notes", "description"],
        },
    },
}


def sanitize_cell(val: Any) -> str:
    """Convert cell cleanly to string and strip formula-injection prefixes."""
    if val is None:
        return ""
    s = str(val).strip()
    if s and s[0] in ("=", "+", "@", "\t", "\r"):
        return s.lstrip("=+@\t\r ").strip()
    return s


def _safe_export_cell(val: Any) -> Any:
    if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@"):
        return f"'{val}"
    return val


def detect_entity_for_sheet(sheet_name: str, headers: List[str]) -> Optional[str]:
    sn = sheet_name.lower().strip()
    hset = {h.lower().strip() for h in headers}
    if "room" in sn or "lab" in sn or "room_code" in hset:
        return "rooms"
    if "faculty" in sn or "staff" in sn or "faculty_code" in hset:
        return "faculty"
    if "batch" in sn or "student" in sn or "batch_code" in hset:
        return "batches"
    if "course" in sn or "subject" in sn or "course_code" in hset:
        return "courses"
    if "calendar" in sn or "holiday" in sn or "event" in sn or "start_date" in hset:
        return "calendar_events"
    return None


def auto_map_headers(entity: str, headers: List[str]) -> Dict[str, str]:
    """Return {canonical_field: source_column_name} best-effort mapping."""
    schema = ENTITY_SCHEMAS.get(entity, {})
    aliases: Dict[str, List[str]] = schema.get("aliases", {})
    norm_headers = {h.lower().strip().replace(" ", "_"): h for h in headers}
    mapping: Dict[str, str] = {}
    for canonical, alias_list in aliases.items():
        for alias in alias_list:
            if alias in norm_headers:
                mapping[canonical] = norm_headers[alias]
                break
    return mapping


def parse_uploaded_workbook(filename: str, content: bytes) -> Dict[str, Dict[str, Any]]:
    """Parse .xlsx, .xls, or .csv securely without executing macros or formulas."""
    if len(content) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise ValueError(f"File exceeds 5 MB upload safety limit ({len(content)} bytes).")

    lower = filename.lower()
    if not any(lower.endswith(ext) for ext in ALLOWED_EXTENSIONS):
        raise ValueError("Unsupported file extension. Allowed formats: .xlsx, .xls, .csv.")

    sheets: Dict[str, Dict[str, Any]] = {}

    if lower.endswith(".csv"):
        text = content.decode("utf-8-sig", errors="replace")
        reader = csv.reader(StringIO(text))
        rows_raw = list(reader)
        if not rows_raw:
            raise ValueError("CSV file contains no header or data rows.")
        headers = [sanitize_cell(h) for h in rows_raw[0]]
        data_rows = []
        for idx, r in enumerate(rows_raw[1:], start=2):
            if not any(str(c).strip() for c in r):
                continue
            row_dict = {
                headers[ci]: sanitize_cell(r[ci]) if ci < len(r) else ""
                for ci in range(len(headers))
                if headers[ci]
            }
            row_dict["__row_num__"] = idx
            data_rows.append(row_dict)
        entity_hint = detect_entity_for_sheet(filename.rsplit(".", 1)[0], headers)
        sheets["CSV Data"] = {
            "sheet_name": "CSV Data",
            "headers": [h for h in headers if h],
            "rows": data_rows,
            "detected_entity": entity_hint,
            "suggested_mapping": auto_map_headers(entity_hint, headers) if entity_hint else {},
        }
        return sheets

    if lower.endswith(".xlsx"):
        # Zip-bomb guard
        try:
            with zipfile.ZipFile(BytesIO(content)) as zf:
                total_uncomp = sum(info.file_size for info in zf.infolist())
                if total_uncomp > MAX_DECOMPRESSED_BYTES:
                    raise ValueError("Decompressed .xlsx content exceeds safety size cap.")
        except zipfile.BadZipFile as exc:
            raise ValueError("Corrupt or invalid .xlsx archive.") from exc

        wb = openpyxl.load_workbook(BytesIO(content), read_only=True, data_only=True)
        try:
            for sname in wb.sheetnames:
                if sname.lower().strip() == "instructions":
                    continue
                ws = wb[sname]
                row_iter = ws.iter_rows(values_only=True)
                try:
                    raw_headers = next(row_iter)
                except StopIteration:
                    continue
                headers = [sanitize_cell(h) for h in raw_headers]
                clean_headers = [h for h in headers if h]
                if not clean_headers:
                    continue
                data_rows = []
                for r_idx, raw_row in enumerate(row_iter, start=2):
                    if not raw_row or not any(c is not None and str(c).strip() for c in raw_row):
                        continue
                    row_dict: Dict[str, Any] = {}
                    for ci, h in enumerate(headers):
                        if h:
                            row_dict[h] = sanitize_cell(raw_row[ci]) if ci < len(raw_row) else ""
                    row_dict["__row_num__"] = r_idx
                    data_rows.append(row_dict)
                entity_hint = detect_entity_for_sheet(sname, clean_headers)
                sheets[sname] = {
                    "sheet_name": sname,
                    "headers": clean_headers,
                    "rows": data_rows,
                    "detected_entity": entity_hint,
                    "suggested_mapping": auto_map_headers(entity_hint, clean_headers) if entity_hint else {},
                }
        finally:
            wb.close()
        return sheets

    # .xls legacy Excel via xlrd
    try:
        book = xlrd.open_workbook(file_contents=content)
    except Exception as exc:
        raise ValueError(f"Failed to parse .xls workbook: {exc}") from exc

    for sname in book.sheet_names():
        if sname.lower().strip() == "instructions":
            continue
        sh = book.sheet_by_name(sname)
        if sh.nrows < 1:
            continue
        headers = [sanitize_cell(sh.cell_value(0, c)) for c in range(sh.ncols)]
        clean_headers = [h for h in headers if h]
        if not clean_headers:
            continue
        data_rows = []
        for r_idx in range(1, sh.nrows):
            vals = [sh.cell_value(r_idx, c) for c in range(sh.ncols)]
            if not any(str(v).strip() for v in vals):
                continue
            row_dict = {
                headers[ci]: sanitize_cell(vals[ci])
                for ci in range(len(headers))
                if headers[ci]
            }
            row_dict["__row_num__"] = r_idx + 1
            data_rows.append(row_dict)
        entity_hint = detect_entity_for_sheet(sname, clean_headers)
        sheets[sname] = {
            "sheet_name": sname,
            "headers": clean_headers,
            "rows": data_rows,
            "detected_entity": entity_hint,
            "suggested_mapping": auto_map_headers(entity_hint, clean_headers) if entity_hint else {},
        }
    return sheets


def _split_list(raw: str) -> List[str]:
    if not raw:
        return []
    return [p.strip() for p in re.split(r"[;|,]", raw) if p.strip()]


def _ensure_building_and_floor(
    db: DBSession, building_name: str, floor_num: int, workspace: str, source_ref: str
) -> Tuple[Building, Floor]:
    b = db.query(Building).filter(Building.name == building_name, Building.workspace == workspace).first()
    if not b:
        code_base = re.sub(r"[^A-Z0-9]", "", building_name.upper())[:6] or "BLK"
        code = f"{code_base}-{workspace.upper()[:2]}-{uuid.uuid4().hex[:3].upper()}"
        existing_cnt = db.query(Building).filter(Building.workspace == workspace).count()
        b = Building(
            code=code,
            name=building_name,
            short_name=building_name[:18],
            description=f"Imported via campus workbook ({workspace})",
            site_x=-16.0 + (existing_cnt % 3) * 18.0,
            site_z=-12.0 + (existing_cnt // 3) * 20.0,
            footprint_w=20.0,
            footprint_d=12.0,
            floor_height=3.6,
            schematic_floors=max(2, floor_num),
            roof_type="hipped",
            source="uploaded",
            source_ref=source_ref,
            source_date=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            workspace=workspace,
            is_synthetic=(workspace == "demo"),
        )
        db.add(b)
        db.flush()
    fl = (
        db.query(Floor)
        .filter(Floor.building_id == b.id, Floor.floor_number == floor_num, Floor.workspace == workspace)
        .first()
    )
    if not fl:
        fl = Floor(
            building_id=b.id,
            floor_number=floor_num,
            label=f"Floor {floor_num}",
            corridor_label=f"{b.short_name} — Level {floor_num}",
            source="uploaded",
            source_ref=source_ref,
            source_date=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            workspace=workspace,
            is_synthetic=(workspace == "demo"),
        )
        db.add(fl)
        db.flush()
    return b, fl


def execute_multi_sheet_import(
    db: DBSession,
    filename: str,
    sheets: Dict[str, Dict[str, Any]],
    workspace: str,
    uploader: str = "Administrator",
    dry_run: bool = False,
    duplicate_policy: str = "skip",
    sheet_configs: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Validate & atomically execute multi-sheet import into `workspace`.
    Guarantees zero silent drops and complete SQL rollback on blocking validation errors.
    """
    batch_uuid = uuid.uuid4().hex
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    source_ref = f"ImportBatch {batch_uuid[:8]} ({filename})"

    errors: List[Dict[str, Any]] = []
    warnings: List[Dict[str, Any]] = []
    summary = {
        "rows_total": 0,
        "created": 0,
        "updated": 0,
        "skipped": 0,
        "errors": 0,
        "warnings": 0,
        "by_entity": {},
    }

    # Resolve processing order so FK targets (rooms, faculty, batches) precede courses
    ordered_sheets: List[Tuple[str, str, Dict[str, str], List[Dict[str, Any]]]] = []
    priority = {"rooms": 0, "faculty": 1, "batches": 2, "courses": 3, "calendar_events": 4}

    for sname, sdata in sheets.items():
        cfg = (sheet_configs or {}).get(sname, {})
        entity = cfg.get("entity") or sdata.get("detected_entity")
        if cfg.get("skip") or not entity or entity not in ENTITY_SCHEMAS:
            continue
        mapping = cfg.get("mapping") or sdata.get("suggested_mapping") or {}
        ordered_sheets.append((sname, entity, mapping, sdata.get("rows", [])))

    ordered_sheets.sort(key=lambda item: priority.get(item[1], 99))

    if not ordered_sheets:
        errors.append({
            "sheet": "Workbook",
            "row": 0,
            "field": "sheets",
            "value": ", ".join(sheets.keys()),
            "message": "No recognizable campus sheets/columns (rooms, faculty, batches, courses) mapped.",
        })

    # Track in-batch codes so courses can reference newly added batches/faculty within the same workbook
    known_batches: Dict[str, Batch] = {
        b.batch_code: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()
    }
    known_faculty: Dict[str, Faculty] = {
        f.faculty_code: f for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()
    }
    known_rooms: Dict[str, Room] = {
        r.room_code: r for r in db.query(Room).filter(Room.workspace == workspace).all()
    }
    known_courses: Dict[str, Course] = {
        c.course_code: c for c in db.query(Course).filter(Course.workspace == workspace).all()
    }

    seen_in_file: Dict[str, Set[str]] = {"rooms": set(), "faculty": set(), "batches": set(), "courses": set()}

    def _get(row: Dict[str, Any], mapping: Dict[str, str], field: str) -> str:
        col = mapping.get(field) or field
        return sanitize_cell(row.get(col, ""))

    def _add_err(sheet: str, row_num: int, field: str, value: Any, msg: str) -> None:
        errors.append({
            "sheet": sheet,
            "row": row_num,
            "field": field,
            "value": str(value)[:80],
            "message": msg,
        })

    for sname, entity, mapping, rows in ordered_sheets:
        ent_stats = summary["by_entity"].setdefault(entity, {"total": 0, "created": 0, "updated": 0, "skipped": 0})
        for row in rows:
            rnum = int(row.get("__row_num__", 0))
            summary["rows_total"] += 1
            ent_stats["total"] += 1

            if entity == "rooms":
                code = _get(row, mapping, "room_code")
                name = _get(row, mapping, "name")
                cap_raw = _get(row, mapping, "capacity")
                building = _get(row, mapping, "building") or "Imported Block A"
                floor_raw = _get(row, mapping, "floor") or "1"
                rtype = (_get(row, mapping, "room_type") or "classroom").lower()
                eq_list = _split_list(_get(row, mapping, "equipment"))

                if not code or not name:
                    _add_err(sname, rnum, "room_code/name", code, "room_code and name are required.")
                    continue
                if code in seen_in_file["rooms"]:
                    _add_err(sname, rnum, "room_code", code, f"Duplicate room_code '{code}' inside uploaded file.")
                    continue
                seen_in_file["rooms"].add(code)

                try:
                    cap = int(float(cap_raw))
                    if cap < 5 or cap > 500:
                        raise ValueError()
                except ValueError:
                    _add_err(sname, rnum, "capacity", cap_raw, "Capacity must be an integer between 5 and 500.")
                    continue

                try:
                    fl_num = int(float(floor_raw))
                    if fl_num < 0 or fl_num > 15:
                        raise ValueError()
                except ValueError:
                    _add_err(sname, rnum, "floor", floor_raw, "Floor must be an integer between 0 and 15.")
                    continue

                if rtype not in ("classroom", "laboratory", "lab"):
                    _add_err(sname, rnum, "room_type", rtype, "room_type must be 'classroom' or 'laboratory'.")
                    continue
                if rtype == "lab":
                    rtype = "laboratory"

                existing = known_rooms.get(code)
                other_ws = db.query(Room).filter(Room.room_code == code, Room.workspace != workspace).first()
                if other_ws:
                    _add_err(sname, rnum, "room_code", code, f"room_code '{code}' already exists in workspace '{other_ws.workspace}'.")
                    continue

                if existing:
                    if duplicate_policy == "fail":
                        _add_err(sname, rnum, "room_code", code, f"Duplicate room_code '{code}' exists (policy=fail).")
                        continue
                    if duplicate_policy == "skip":
                        summary["skipped"] += 1
                        ent_stats["skipped"] += 1
                        continue
                    # update
                    b_obj, f_obj = _ensure_building_and_floor(db, building, fl_num, workspace, source_ref)
                    existing.name = name
                    existing.building = b_obj.name
                    existing.building_id = b_obj.id
                    existing.floor = f_obj.floor_number
                    existing.floor_id = f_obj.id
                    existing.capacity = cap
                    existing.room_type = rtype
                    existing.source = "uploaded"
                    existing.source_ref = source_ref
                    existing.source_date = today_str
                    summary["updated"] += 1
                    ent_stats["updated"] += 1
                else:
                    b_obj, f_obj = _ensure_building_and_floor(db, building, fl_num, workspace, source_ref)
                    new_r = Room(
                        room_code=code,
                        name=name,
                        building=b_obj.name,
                        building_id=b_obj.id,
                        floor=f_obj.floor_number,
                        floor_id=f_obj.id,
                        capacity=cap,
                        room_type=rtype,
                        wing=_get(row, mapping, "wing") or "Main Wing",
                        is_available=True,
                        is_synthetic=(workspace == "demo"),
                        source="uploaded",
                        source_ref=source_ref,
                        source_date=today_str,
                        workspace=workspace,
                    )
                    db.add(new_r)
                    db.flush()
                    for eq_name in eq_list:
                        eq = db.query(Equipment).filter(Equipment.name == eq_name).first()
                        if not eq:
                            eq = Equipment(
                                code=re.sub(r"[^A-Z0-9]", "", eq_name.upper())[:10] + f"-{uuid.uuid4().hex[:3].upper()}",
                                name=eq_name,
                                category="imported",
                            )
                            db.add(eq)
                            db.flush()
                        db.add(RoomEquipment(room_id=new_r.id, equipment_id=eq.id, quantity=1, status="operational"))
                    known_rooms[code] = new_r
                    summary["created"] += 1
                    ent_stats["created"] += 1

            elif entity == "faculty":
                code = _get(row, mapping, "faculty_code")
                name = _get(row, mapping, "name")
                dept = _get(row, mapping, "department")
                email = _get(row, mapping, "email") or f"{code.lower()}@campus.local"
                spec = _get(row, mapping, "specialization") or dept
                wl_raw = _get(row, mapping, "max_workload") or "16"

                if not code or not name or not dept:
                    _add_err(sname, rnum, "faculty_code/name/department", code, "faculty_code, name, and department are required.")
                    continue
                if code in seen_in_file["faculty"]:
                    _add_err(sname, rnum, "faculty_code", code, f"Duplicate faculty_code '{code}' inside file.")
                    continue
                seen_in_file["faculty"].add(code)
                if "@" not in email:
                    _add_err(sname, rnum, "email", email, "Invalid email address.")
                    continue
                try:
                    wl = int(float(wl_raw))
                    if wl < 1 or wl > 40:
                        raise ValueError()
                except ValueError:
                    _add_err(sname, rnum, "max_workload", wl_raw, "max_workload must be between 1 and 40.")
                    continue

                other_ws = db.query(Faculty).filter(Faculty.faculty_code == code, Faculty.workspace != workspace).first()
                if other_ws:
                    _add_err(sname, rnum, "faculty_code", code, f"faculty_code '{code}' exists in workspace '{other_ws.workspace}'.")
                    continue

                existing = known_faculty.get(code)
                if existing:
                    if duplicate_policy == "fail":
                        _add_err(sname, rnum, "faculty_code", code, f"Duplicate faculty_code '{code}' exists.")
                        continue
                    if duplicate_policy == "skip":
                        summary["skipped"] += 1
                        ent_stats["skipped"] += 1
                        continue
                    existing.name = name
                    existing.email = email
                    existing.department = dept
                    existing.specialization = spec
                    existing.max_workload = wl
                    summary["updated"] += 1
                    ent_stats["updated"] += 1
                else:
                    new_f = Faculty(
                        faculty_code=code,
                        name=name,
                        email=email,
                        department=dept,
                        specialization=spec,
                        max_workload=wl,
                        is_active=True,
                        is_synthetic=(workspace == "demo"),
                        workspace=workspace,
                    )
                    db.add(new_f)
                    db.flush()
                    known_faculty[code] = new_f
                    summary["created"] += 1
                    ent_stats["created"] += 1

            elif entity == "batches":
                code = _get(row, mapping, "batch_code")
                name = _get(row, mapping, "name")
                dept = _get(row, mapping, "department")
                year_raw = _get(row, mapping, "year") or "2"
                str_raw = _get(row, mapping, "strength")

                if not code or not name or not dept:
                    _add_err(sname, rnum, "batch_code/name/department", code, "batch_code, name, and department are required.")
                    continue
                if code in seen_in_file["batches"]:
                    _add_err(sname, rnum, "batch_code", code, f"Duplicate batch_code '{code}' inside file.")
                    continue
                seen_in_file["batches"].add(code)

                try:
                    yr = int(float(year_raw))
                    strength = int(float(str_raw))
                    if yr < 1 or yr > 6 or strength < 5 or strength > 300:
                        raise ValueError()
                except ValueError:
                    _add_err(sname, rnum, "year/strength", f"{year_raw}/{str_raw}", "year (1..6) and strength (5..300) must be valid integers.")
                    continue

                other_ws = db.query(Batch).filter(Batch.batch_code == code, Batch.workspace != workspace).first()
                if other_ws:
                    _add_err(sname, rnum, "batch_code", code, f"batch_code '{code}' exists in workspace '{other_ws.workspace}'.")
                    continue

                existing = known_batches.get(code)
                if existing:
                    if duplicate_policy == "fail":
                        _add_err(sname, rnum, "batch_code", code, f"Duplicate batch_code '{code}' exists.")
                        continue
                    if duplicate_policy == "skip":
                        summary["skipped"] += 1
                        ent_stats["skipped"] += 1
                        continue
                    existing.name = name
                    existing.department = dept
                    existing.year = yr
                    existing.strength = strength
                    summary["updated"] += 1
                    ent_stats["updated"] += 1
                else:
                    new_b = Batch(
                        batch_code=code,
                        name=name,
                        department=dept,
                        year=yr,
                        strength=strength,
                        is_synthetic=(workspace == "demo"),
                        workspace=workspace,
                    )
                    db.add(new_b)
                    db.flush()
                    known_batches[code] = new_b
                    summary["created"] += 1
                    ent_stats["created"] += 1

            elif entity == "courses":
                code = _get(row, mapping, "course_code")
                name = _get(row, mapping, "name")
                dept = _get(row, mapping, "department")
                hrs_raw = _get(row, mapping, "weekly_hours")
                rtype = (_get(row, mapping, "required_room_type") or "classroom").lower()
                eq_list = _split_list(_get(row, mapping, "required_equipment"))
                b_codes = _split_list(_get(row, mapping, "batch_codes"))
                f_codes = _split_list(_get(row, mapping, "faculty_codes"))

                if not code or not name or not dept:
                    _add_err(sname, rnum, "course_code/name/department", code, "course_code, name, and department are required.")
                    continue
                if code in seen_in_file["courses"]:
                    _add_err(sname, rnum, "course_code", code, f"Duplicate course_code '{code}' inside file.")
                    continue
                seen_in_file["courses"].add(code)

                try:
                    hrs = int(float(hrs_raw))
                    if hrs < 1 or hrs > 16:
                        raise ValueError()
                except ValueError:
                    _add_err(sname, rnum, "weekly_hours", hrs_raw, "weekly_hours must be integer 1..16.")
                    continue

                if rtype == "lab":
                    rtype = "laboratory"
                if rtype not in ("classroom", "laboratory"):
                    _add_err(sname, rnum, "required_room_type", rtype, "required_room_type must be 'classroom' or 'laboratory'.")
                    continue

                missing_batches = [bc for bc in b_codes if bc not in known_batches]
                if missing_batches:
                    _add_err(sname, rnum, "batch_codes", ", ".join(missing_batches), f"Unknown batch FK(s): {', '.join(missing_batches)}")
                    continue
                missing_faculty = [fc for fc in f_codes if fc not in known_faculty]
                if missing_faculty:
                    _add_err(sname, rnum, "faculty_codes", ", ".join(missing_faculty), f"Unknown faculty FK(s): {', '.join(missing_faculty)}")
                    continue
                if not b_codes:
                    warnings.append({"sheet": sname, "row": rnum, "field": "batch_codes", "message": f"Course {code} has no batches assigned; 0 weekly sessions generated until linked."})

                other_ws = db.query(Course).filter(Course.course_code == code, Course.workspace != workspace).first()
                if other_ws:
                    _add_err(sname, rnum, "course_code", code, f"course_code '{code}' exists in workspace '{other_ws.workspace}'.")
                    continue

                b_ids = [known_batches[bc].id for bc in b_codes]
                existing = known_courses.get(code)
                if existing:
                    if duplicate_policy == "fail":
                        _add_err(sname, rnum, "course_code", code, f"Duplicate course_code '{code}' exists.")
                        continue
                    if duplicate_policy == "skip":
                        summary["skipped"] += 1
                        ent_stats["skipped"] += 1
                        continue
                    existing.name = name
                    existing.department = dept
                    existing.weekly_hours = hrs
                    existing.required_room_type = rtype
                    existing.required_equipment_json = eq_list
                    existing.assigned_batch_ids_json = b_ids
                    existing.batch_id = b_ids[0] if b_ids else None
                    db.query(FacultyCourse).filter(FacultyCourse.course_id == existing.id).delete()
                    for idx, fc in enumerate(f_codes):
                        db.add(FacultyCourse(faculty_id=known_faculty[fc].id, course_id=existing.id, is_primary=(idx == 0)))
                    db.flush()
                    sync_sessions_for_course(db, existing)
                    summary["updated"] += 1
                    ent_stats["updated"] += 1
                else:
                    new_c = Course(
                        course_code=code,
                        name=name,
                        department=dept,
                        weekly_hours=hrs,
                        required_room_type=rtype,
                        required_equipment_json=eq_list,
                        batch_id=b_ids[0] if b_ids else None,
                        assigned_batch_ids_json=b_ids,
                        is_synthetic=(workspace == "demo"),
                        workspace=workspace,
                    )
                    db.add(new_c)
                    db.flush()
                    for idx, fc in enumerate(f_codes):
                        db.add(FacultyCourse(faculty_id=known_faculty[fc].id, course_id=new_c.id, is_primary=(idx == 0)))
                    db.flush()
                    sync_sessions_for_course(db, new_c)
                    known_courses[code] = new_c
                    summary["created"] += 1
                    ent_stats["created"] += 1

            elif entity == "calendar_events":
                title = _get(row, mapping, "title")
                cat = _get(row, mapping, "category").lower().replace(" ", "_") or "institutional_holiday"
                s_dt = _get(row, mapping, "start_date")
                e_dt = _get(row, mapping, "end_date") or s_dt
                blk_raw = _get(row, mapping, "blocks_regular_classes").lower()
                blk = blk_raw in ("true", "1", "yes", "y") or cat in ("public_holiday", "institutional_holiday", "examination", "vacation")
                dept = _get(row, mapping, "department") or None
                notes = _get(row, mapping, "notes")
                if not title or not re.match(r"^\d{4}-\d{2}-\d{2}$", s_dt) or not re.match(r"^\d{4}-\d{2}-\d{2}$", e_dt):
                    _add_err(sname, r_num, "start_date", f"{title} / {s_dt}", "CalendarEvent requires title and YYYY-MM-DD dates.")
                    summary["skipped"] += 1
                    ent_stats["skipped"] += 1
                    continue
                active_yr = db.query(AcademicYear).filter(AcademicYear.workspace == workspace, AcademicYear.is_active == True).first()  # noqa: E712
                db.add(
                    CalendarEvent(
                        academic_year_id=active_yr.id if active_yr else None,
                        title=title,
                        category=cat,
                        start_date=s_dt,
                        end_date=e_dt,
                        is_full_day=True,
                        affected_periods_json=list(PERIODS),
                        department=dept,
                        blocks_regular_classes=blk,
                        notes=notes,
                        workspace=workspace,
                        is_synthetic=(workspace == "demo"),
                        created_by=uploader,
                    )
                )
                summary["created"] += 1
                ent_stats["created"] += 1

    summary["errors"] = len(errors)
    summary["warnings"] = len(warnings)

    if errors or dry_run:
        db.rollback()
        status = "DRY_RUN_VALID" if (dry_run and not errors) else ("DRY_RUN_ERRORS" if dry_run else "FAILED")
    else:
        record_audit(
            db,
            action="IMPORT_COMMIT",
            entity_type="import_batch",
            actor=uploader,
            summary=f"Imported {summary['created']} created, {summary['updated']} updated ({summary['skipped']} skipped) from {filename}",
            details={"batch_uuid": batch_uuid, "summary": summary},
            workspace=workspace,
        )
        status = "COMPLETED"

    batch = ImportBatch(
        batch_uuid=batch_uuid,
        workspace=workspace,
        dataset_kind="multi_sheet" if len(ordered_sheets) > 1 else ordered_sheets[0][1],
        filename=filename,
        uploader=uploader,
        status=status,
        dry_run=dry_run,
        duplicate_policy=duplicate_policy,
        sheet_names_json=list(sheets.keys()),
        mapping_json={sn: m for sn, _, m, _ in ordered_sheets},
        summary_json=summary,
        errors_json=errors + warnings,
    )
    db.add(batch)
    db.commit()
    db.refresh(batch)

    return {
        "import_batch_id": batch.batch_uuid,
        "workspace": workspace,
        "status": batch.status,
        "dry_run": dry_run,
        "committed": status == "COMPLETED",
        "rolled_back": len(errors) > 0 and not dry_run,
        "summary": summary,
        "errors": errors,
        "warnings": warnings,
    }


def build_template_xlsx() -> bytes:
    wb = openpyxl.Workbook()
    ws_inst = wb.active
    ws_inst.title = "Instructions"
    ws_inst.append(["CAMPUSNEXUS Multi-Sheet Import Template", "Notes"])
    ws_inst.append(["Supported Extensions", ".xlsx, .xls, .csv (max 5 MB, no macro execution)"])
    ws_inst.append(["Workspaces", "Active workspace set in top bar (Demo vs Real Institution)"])
    ws_inst.append(["Room Types", "Allowed values: classroom | laboratory"])
    ws_inst.append(["List Separators", "Use semicolon (;) inside equipment, batch_codes, faculty_codes"])

    ws_rooms = wb.create_sheet("Rooms")
    ws_rooms.append(["room_code", "name", "building", "floor", "capacity", "room_type", "equipment"])
    ws_rooms.append(["R-101", "Lecture Hall 101", "Main Academic Block", 1, 60, "classroom", "Projector; Smart Board"])
    ws_rooms.append(["L-201", "AI & Computing Lab", "Innovation Wing", 2, 64, "laboratory", "GPU Workstations; Linux Dual-Boot"])

    ws_fac = wb.create_sheet("Faculty")
    ws_fac.append(["faculty_code", "name", "email", "department", "specialization", "max_workload"])
    ws_fac.append(["F-101", "Dr. Kavitha Subramanian", "kavitha@rmkcet.example", "CSE", "Algorithms", 16])

    ws_bat = wb.create_sheet("Batches")
    ws_bat.append(["batch_code", "name", "department", "year", "strength"])
    ws_bat.append(["CSE-2A", "CSE Year 2 Section A", "CSE", 2, 58])

    ws_crs = wb.create_sheet("Courses")
    ws_crs.append(["course_code", "name", "department", "weekly_hours", "required_room_type", "required_equipment", "batch_codes", "faculty_codes"])
    ws_crs.append(["CS3301", "Data Structures", "CSE", 4, "classroom", "Projector", "CSE-2A", "F-101"])

    ws_cal = wb.create_sheet("CalendarEvents")
    ws_cal.append(["title", "category", "start_date", "end_date", "blocks_regular_classes", "department", "notes"])
    ws_cal.append(["Pongal Institutional Holiday", "institutional_holiday", "2027-01-14", "2027-01-16", "true", "", "Institution closed"])

    buf = BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


def compute_smart_import_diff(
    db: DBSession,
    sheets: Dict[str, Dict[str, Any]],
    sheet_configs: Optional[Dict[str, Dict[str, Any]]],
    workspace: str,
) -> Dict[str, Any]:
    """
    Compare uploaded workbook rows against active SQLite records in `workspace`,
    classifying every row as new | updated | unchanged | conflict without writing to DB.
    """
    existing_rooms = {r.room_code: r for r in db.query(Room).filter(Room.workspace == workspace).all()}
    existing_fac = {f.faculty_code: f for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()}
    existing_bat = {b.batch_code: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
    existing_crs = {c.course_code: c for c in db.query(Course).filter(Course.workspace == workspace).all()}

    rows_diff: List[Dict[str, Any]] = []
    counts = {"new": 0, "updated": 0, "unchanged": 0, "conflict": 0}
    seen_codes: Dict[str, Set[str]] = {"rooms": set(), "faculty": set(), "batches": set(), "courses": set()}

    def _get(row: Dict[str, Any], mapping: Dict[str, str], field: str) -> str:
        col = mapping.get(field) or field
        return sanitize_cell(row.get(col, ""))

    for sname, sdata in sheets.items():
        cfg = (sheet_configs or {}).get(sname, {})
        entity = cfg.get("entity") or sdata.get("detected_entity")
        if cfg.get("skip") or not entity or entity not in ENTITY_SCHEMAS:
            continue
        mapping = cfg.get("mapping") or sdata.get("suggested_mapping") or {}
        for row in sdata.get("rows", []):
            r_num = row.get("__row_num__", 0)
            if entity == "rooms":
                code = _get(row, mapping, "room_code")
                name = _get(row, mapping, "name")
                cap_raw = _get(row, mapping, "capacity")
                if not code or not name or not cap_raw.isdigit():
                    counts["conflict"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code or "(missing)", "action": "conflict", "changes": ["Missing room_code, name, or numeric capacity"]})
                    continue
                seen_codes["rooms"].add(code)
                ex = existing_rooms.get(code)
                if not ex:
                    counts["new"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "new", "changes": [f"{name} (cap {cap_raw})"]})
                else:
                    diffs = []
                    if ex.name != name:
                        diffs.append(f"name: {ex.name} -> {name}")
                    if ex.capacity != int(cap_raw):
                        diffs.append(f"capacity: {ex.capacity} -> {cap_raw}")
                    if diffs:
                        counts["updated"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "updated", "changes": diffs})
                    else:
                        counts["unchanged"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "unchanged", "changes": []})

            elif entity == "faculty":
                code = _get(row, mapping, "faculty_code")
                name = _get(row, mapping, "name")
                dept = _get(row, mapping, "department")
                if not code or not name or not dept:
                    counts["conflict"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code or "(missing)", "action": "conflict", "changes": ["Missing faculty_code, name, or department"]})
                    continue
                seen_codes["faculty"].add(code)
                ex = existing_fac.get(code)
                if not ex:
                    counts["new"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "new", "changes": [f"{name} ({dept})"]})
                else:
                    diffs = []
                    if ex.name != name:
                        diffs.append(f"name: {ex.name} -> {name}")
                    if ex.department != dept:
                        diffs.append(f"department: {ex.department} -> {dept}")
                    if diffs:
                        counts["updated"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "updated", "changes": diffs})
                    else:
                        counts["unchanged"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "unchanged", "changes": []})

            elif entity == "batches":
                code = _get(row, mapping, "batch_code")
                name = _get(row, mapping, "name")
                str_raw = _get(row, mapping, "strength")
                if not code or not name or not str_raw.isdigit():
                    counts["conflict"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code or "(missing)", "action": "conflict", "changes": ["Missing batch_code, name, or numeric strength"]})
                    continue
                seen_codes["batches"].add(code)
                ex = existing_bat.get(code)
                if not ex:
                    counts["new"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "new", "changes": [f"{name} ({str_raw})"]})
                else:
                    diffs = []
                    if ex.strength != int(str_raw):
                        diffs.append(f"strength: {ex.strength} -> {str_raw}")
                    if diffs:
                        counts["updated"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "updated", "changes": diffs})
                    else:
                        counts["unchanged"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "unchanged", "changes": []})

            elif entity == "courses":
                code = _get(row, mapping, "course_code")
                name = _get(row, mapping, "name")
                hrs_raw = _get(row, mapping, "weekly_hours")
                if not code or not name or not hrs_raw.isdigit():
                    counts["conflict"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code or "(missing)", "action": "conflict", "changes": ["Missing course_code, name, or numeric weekly_hours"]})
                    continue
                seen_codes["courses"].add(code)
                ex = existing_crs.get(code)
                if not ex:
                    counts["new"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "new", "changes": [f"{name} ({hrs_raw}h)"]})
                else:
                    diffs = []
                    if ex.weekly_hours != int(hrs_raw):
                        diffs.append(f"weekly_hours: {ex.weekly_hours} -> {hrs_raw}")
                    if ex.name != name:
                        diffs.append(f"name: {ex.name} -> {name}")
                    if diffs:
                        counts["updated"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "updated", "changes": diffs})
                    else:
                        counts["unchanged"] += 1
                        rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": code, "action": "unchanged", "changes": []})

            elif entity == "calendar_events":
                title = _get(row, mapping, "title")
                s_dt = _get(row, mapping, "start_date")
                if not title or not re.match(r"^\d{4}-\d{2}-\d{2}$", s_dt):
                    counts["conflict"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": title or "(missing)", "action": "conflict", "changes": ["Invalid title or YYYY-MM-DD start_date"]})
                else:
                    counts["new"] += 1
                    rows_diff.append({"sheet": sname, "row": r_num, "entity": entity, "code": title, "action": "new", "changes": [s_dt]})

    inactive_candidates = {
        "rooms": sorted(set(existing_rooms.keys()) - seen_codes["rooms"]) if seen_codes["rooms"] else [],
        "faculty": sorted(set(existing_fac.keys()) - seen_codes["faculty"]) if seen_codes["faculty"] else [],
        "batches": sorted(set(existing_bat.keys()) - seen_codes["batches"]) if seen_codes["batches"] else [],
        "courses": sorted(set(existing_crs.keys()) - seen_codes["courses"]) if seen_codes["courses"] else [],
    }
    return {
        "workspace": workspace,
        "summary": counts,
        "rows": rows_diff[:120],
        "inactive_candidates": inactive_candidates,
    }


def build_workspace_export_xlsx(db: DBSession, workspace: str) -> bytes:
    wb = openpyxl.Workbook()
    ws_rooms = wb.active
    ws_rooms.title = "Rooms"
    ws_rooms.append(["room_code", "name", "building", "floor", "capacity", "room_type", "source", "is_available"])
    for r in db.query(Room).filter(Room.workspace == workspace).order_by(Room.room_code.asc()).all():
        ws_rooms.append([_safe_export_cell(v) for v in (r.room_code, r.name, r.building, r.floor, r.capacity, r.room_type, r.source, r.is_available)])

    ws_fac = wb.create_sheet("Faculty")
    ws_fac.append(["faculty_code", "name", "email", "department", "specialization", "max_workload"])
    for f in db.query(Faculty).filter(Faculty.workspace == workspace).order_by(Faculty.faculty_code.asc()).all():
        ws_fac.append([_safe_export_cell(v) for v in (f.faculty_code, f.name, f.email, f.department, f.specialization, f.max_workload)])

    ws_bat = wb.create_sheet("Batches")
    ws_bat.append(["batch_code", "name", "department", "year", "strength"])
    for b in db.query(Batch).filter(Batch.workspace == workspace).order_by(Batch.batch_code.asc()).all():
        ws_bat.append([_safe_export_cell(v) for v in (b.batch_code, b.name, b.department, b.year, b.strength)])

    ws_crs = wb.create_sheet("Courses")
    ws_crs.append(["course_code", "name", "department", "weekly_hours", "required_room_type"])
    for c in db.query(Course).filter(Course.workspace == workspace).order_by(Course.course_code.asc()).all():
        ws_crs.append([_safe_export_cell(v) for v in (c.course_code, c.name, c.department, c.weekly_hours, c.required_room_type)])

    buf = BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()
