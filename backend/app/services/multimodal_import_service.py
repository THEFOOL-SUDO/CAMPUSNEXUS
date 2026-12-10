import json
import uuid
from datetime import datetime, timezone
from io import BytesIO
from typing import Any, Dict, List, Optional

import openpyxl
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal
from app.config import get_settings
from app.models import (
    Allocation,
    Batch,
    Course,
    DAYS,
    Faculty,
    FacultyCourse,
    ImportedDocument,
    PERIODS,
    Room,
    Session,
    Syllabus,
    SyllabusTopic,
    SyllabusUnit,
    TimetableVersion,
)
from app.services.calendar_import_service import analyze_calendar_workbook, commit_analyzed_calendar
from app.services.import_service import MAX_UPLOAD_BYTES, sanitize_cell
from app.services.session_sync import sync_sessions_for_course
from app.solver.validator import validate_allocations

ALLOWED_MULTIMODAL_EXTS = (".xlsx", ".xls", ".csv", ".pdf", ".jpg", ".jpeg", ".png")

MIME_MAP = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


def _extract_spreadsheet_generic(filename: str, content: bytes, import_kind: str) -> Dict[str, Any]:
    lower = filename.lower()
    rows: List[Dict[str, Any]] = []
    headers: List[str] = []

    if lower.endswith(".csv"):
        import csv
        from io import StringIO

        reader = csv.reader(StringIO(content.decode("utf-8-sig", errors="replace")))
        raw = list(reader)
        if not raw:
            raise ValueError("CSV file is empty.")
        headers = [sanitize_cell(h) for h in raw[0] if sanitize_cell(h)]
        for idx, r in enumerate(raw[1:], start=2):
            if not any(str(c).strip() for c in r):
                continue
            obj = {headers[i]: sanitize_cell(r[i]) if i < len(r) else "" for i in range(len(headers))}
            obj["__row__"] = idx
            rows.append(obj)
    elif lower.endswith(".xlsx"):
        wb = openpyxl.load_workbook(BytesIO(content), read_only=True, data_only=True)
        try:
            for sname in wb.sheetnames:
                if sname.lower().strip() == "instructions":
                    continue
                ws = wb[sname]
                it = ws.iter_rows(values_only=True)
                try:
                    raw_hdr = next(it)
                except StopIteration:
                    continue
                hdr = [sanitize_cell(c) for c in raw_hdr]
                clean_hdr = [h for h in hdr if h]
                if not headers:
                    headers = clean_hdr
                for r_idx, r_vals in enumerate(it, start=2):
                    if not r_vals or not any(c is not None and str(c).strip() for c in r_vals):
                        continue
                    obj = {hdr[i]: sanitize_cell(r_vals[i]) if i < len(r_vals) else "" for i in range(len(hdr)) if hdr[i]}
                    obj["__sheet__"] = sname
                    obj["__row__"] = r_idx
                    rows.append(obj)
        finally:
            wb.close()
    elif lower.endswith(".xls"):
        import xlrd

        book = xlrd.open_workbook(file_contents=content)
        for sname in book.sheet_names():
            sh = book.sheet_by_name(sname)
            if sh.nrows < 2:
                continue
            hdr = [sanitize_cell(sh.cell_value(0, c)) for c in range(sh.ncols)]
            if not headers:
                headers = [h for h in hdr if h]
            for r_idx in range(1, sh.nrows):
                vals = [sh.cell_value(r_idx, c) for c in range(sh.ncols)]
                if not any(str(v).strip() for v in vals):
                    continue
                obj = {hdr[c]: sanitize_cell(vals[c]) for c in range(sh.ncols) if hdr[c]}
                obj["__sheet__"] = sname
                obj["__row__"] = r_idx + 1
                rows.append(obj)

    return {
        "document_type": import_kind,
        "headers": headers,
        "records": rows[:250],
        "confidence": 0.96 if rows else 0.4,
        "missing_info": [] if rows else ["No structured data rows detected in spreadsheet."],
    }


def _analyze_pdf_or_image_with_gemini(
    filename: str,
    ext: str,
    content: bytes,
    import_kind: str,
) -> Dict[str, Any]:
    settings = get_settings()
    warnings: List[str] = []

    if settings.gemini_configured:
        try:
            from google import genai  # type: ignore
            from google.genai import types  # type: ignore

            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            schema_hint = {
                "timetable": "records: [{day, period, course_code, course_name, batch_code, faculty_code, faculty_name, room_code, department}]",
                "calendar": "records: [{title, category, start_date (YYYY-MM-DD), end_date (YYYY-MM-DD), blocks_regular_classes (bool), department, notes}]",
                "faculty": "records: [{faculty_code, name, department, specialization, email, max_workload, course_codes}]",
                "syllabus": "records: [{course_code, unit_number, unit_title, topic_title, planned_hours, planned_completion_date}]",
            }.get(import_kind, "records: []")

            prompt = (
                "Extract structured academic institutional data strictly from the uploaded document. "
                "Do NOT invent values not present in the file. Return ONLY valid JSON with keys: "
                "document_type, academic_year, department, batch_code, semester, confidence (0.0..1.0), "
                f"missing_info (list of strings), records (list of objects matching {schema_hint}). "
                f"Expected document kind: {import_kind}."
            )
            mime = MIME_MAP.get(ext, "application/octet-stream")
            resp = client.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=[
                    types.Part.from_bytes(data=content, mime_type=mime),
                    prompt,
                ],
            )
            txt = (resp.text or "").strip()
            # Strip markdown code fences if present
            if txt.startswith("```"):
                txt = txt.split("\n", 1)[-1]
                if txt.endswith("```"):
                    txt = txt[:-3]
            parsed = json.loads(txt.strip())
            recs = parsed.get("records") or []
            conf = float(parsed.get("confidence", 0.78 if recs else 0.35))
            if conf < 0.75:
                warnings.append("Gemini reported moderate/low extraction confidence — review and correct rows before committing.")
            return {
                "extractor_mode": "gemini_multimodal",
                "confidence": conf,
                "warnings": warnings + list(parsed.get("missing_info") or []),
                "extracted": parsed,
            }
        except Exception as exc:
            warnings.append(f"Gemini multimodal extraction unavailable ({type(exc).__name__}); returning manual review template.")

    # Safe deterministic fallback review scaffold (never invents fake domain records)
    warnings.append(
        "Unstructured PDF/Image requires human verification or live Gemini multimodal extraction. "
        "Add/verify structured rows below before committing."
    )
    return {
        "extractor_mode": "deterministic_review_required",
        "confidence": 0.35,
        "warnings": warnings,
        "extracted": {
            "document_type": import_kind,
            "academic_year": "",
            "department": "",
            "batch_code": "",
            "semester": "",
            "missing_info": [f"Manual verification required for '{filename}' ({ext})"],
            "records": [],
        },
    }


def extract_and_stage_document(
    db: DBSession,
    filename: str,
    content: bytes,
    import_kind: str,
    workspace: str,
    actor: ActorPrincipal,
) -> Dict[str, Any]:
    if len(content) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise ValueError("Uploaded file exceeds 5 MB safety size ceiling.")
    lower = filename.lower()
    ext = next((e for e in ALLOWED_MULTIMODAL_EXTS if lower.endswith(e)), None)
    if not ext:
        raise ValueError(f"Unsupported file format. Allowed: {', '.join(ALLOWED_MULTIMODAL_EXTS)}")
    if import_kind not in ("timetable", "calendar", "faculty", "syllabus"):
        raise ValueError("import_kind must be timetable, calendar, faculty, or syllabus.")

    warnings: List[str] = []
    if ext in (".xlsx", ".xls", ".csv"):
        if import_kind == "calendar":
            cal_plan = analyze_calendar_workbook(db, filename=filename, content=content, workspace=workspace)
            extracted = {
                "document_type": "calendar",
                "academic_year": cal_plan["detected_academic_year"],
                "semesters": cal_plan["proposed_semesters"],
                "summary": cal_plan["summary"],
                "records": cal_plan["preview_events"],
                "full_calendar_plan": cal_plan,
            }
            warnings = [e.get("message", "") for e in cal_plan.get("errors", [])]
            conf = 0.96 if not warnings else 0.78
            mode = "deterministic"
        else:
            parsed = _extract_spreadsheet_generic(filename, content, import_kind)
            extracted = parsed
            conf = float(parsed.get("confidence", 0.9))
            warnings = list(parsed.get("missing_info") or [])
            mode = "deterministic"
    else:
        ai_res = _analyze_pdf_or_image_with_gemini(filename, ext, content, import_kind)
        extracted = ai_res["extracted"]
        conf = float(ai_res["confidence"])
        warnings = ai_res["warnings"]
        mode = ai_res["extractor_mode"]

    doc = ImportedDocument(
        doc_uuid=uuid.uuid4().hex,
        workspace=workspace,
        import_kind=import_kind,
        filename=filename,
        file_ext=ext,
        file_size=len(content),
        extractor_mode=mode,
        extracted_json=extracted,
        confidence_score=conf,
        warnings_json=warnings,
        status="extracted",
        uploaded_by=actor.full_name,
    )
    db.add(doc)
    record_audit(
        db,
        action="MULTIMODAL_EXTRACT",
        entity_type="imported_document",
        actor=actor.full_name,
        summary=f"Extracted {import_kind} from '{filename}' via {mode} (confidence={conf:.2f})",
        workspace=workspace,
    )
    db.commit()
    db.refresh(doc)
    return serialize_imported_doc(doc)


def serialize_imported_doc(doc: ImportedDocument) -> Dict[str, Any]:
    return {
        "id": doc.id,
        "doc_uuid": doc.doc_uuid,
        "workspace": doc.workspace,
        "import_kind": doc.import_kind,
        "filename": doc.filename,
        "file_ext": doc.file_ext,
        "file_size": doc.file_size,
        "extractor_mode": doc.extractor_mode,
        "confidence_score": doc.confidence_score,
        "warnings": doc.warnings_json or [],
        "extracted": doc.extracted_json or {},
        "status": doc.status,
        "uploaded_by": doc.uploaded_by,
        "created_at": doc.created_at.isoformat() if doc.created_at else None,
    }


def _day_to_index(raw_day: Any) -> Optional[int]:
    if isinstance(raw_day, int) and 0 <= raw_day <= 4:
        return raw_day
    s = str(raw_day or "").strip().lower()
    mapping = {"mon": 0, "monday": 0, "0": 0, "tue": 1, "tuesday": 1, "1": 1, "wed": 2, "wednesday": 2, "2": 2, "thu": 3, "thursday": 3, "3": 3, "fri": 4, "friday": 4, "4": 4}
    return mapping.get(s)


def commit_imported_document(
    db: DBSession,
    doc_uuid: str,
    reviewed_records: List[Dict[str, Any]],
    publish_if_valid: bool,
    actor: ActorPrincipal,
    workspace: str,
    meta_overrides: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    doc = db.query(ImportedDocument).filter(ImportedDocument.doc_uuid == doc_uuid, ImportedDocument.workspace == workspace).first()
    if not doc:
        raise ValueError("Imported document not found in active workspace.")

    meta = meta_overrides or {}
    kind = doc.import_kind

    if kind == "calendar":
        extracted = dict(doc.extracted_json or {})
        cal_plan = extracted.get("full_calendar_plan") or {
            "filename": doc.filename,
            "detected_academic_year": meta.get("academic_year") or extracted.get("academic_year") or {
                "code": "AY-2026-27-IMP",
                "name": "Academic Year 2026–2027 (Imported)",
                "start_date": min((r.get("start_date", "2026-07-15") for r in reviewed_records), default="2026-07-15"),
                "end_date": max((r.get("end_date", "2027-05-31") for r in reviewed_records), default="2027-05-31"),
            },
            "proposed_semesters": extracted.get("semesters") or [],
            "preview_events": reviewed_records,
        }
        cal_plan["preview_events"] = reviewed_records
        res = commit_analyzed_calendar(db, plan=cal_plan, replace_existing_year_events=True, workspace=workspace, actor_name=actor.full_name)
        doc.status = "committed"
        db.commit()
        return {"committed": True, "import_kind": "calendar", "result": res}

    if kind == "faculty":
        created = 0
        updated = 0
        for row in reviewed_records:
            code = sanitize_cell(row.get("faculty_code") or row.get("code"))
            name = sanitize_cell(row.get("name") or row.get("faculty_name"))
            dept = sanitize_cell(row.get("department") or meta.get("department") or "CSE")
            if not code or not name:
                continue
            fac = db.query(Faculty).filter(Faculty.faculty_code == code, Faculty.workspace == workspace).first()
            if fac:
                fac.name = name
                fac.department = dept
                fac.specialization = sanitize_cell(row.get("specialization")) or fac.specialization
                updated += 1
            else:
                fac = Faculty(
                    faculty_code=code,
                    name=name,
                    email=sanitize_cell(row.get("email")) or f"{code.lower()}@rmkcet.example",
                    department=dept,
                    specialization=sanitize_cell(row.get("specialization")) or "Core Computing",
                    max_workload=int(row.get("max_workload") or 16),
                    workspace=workspace,
                    is_synthetic=(workspace == "demo"),
                )
                db.add(fac)
                created += 1
        doc.status = "committed"
        record_audit(db, action="COMMIT_MULTIMODAL_FACULTY", entity_type="imported_document", entity_id=doc.id, actor=actor.full_name, summary=f"Committed faculty import ({created} created, {updated} updated)", workspace=workspace)
        db.commit()
        return {"committed": True, "import_kind": "faculty", "created": created, "updated": updated}

    if kind == "syllabus":
        courses = {c.course_code: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
        batches = {b.batch_code: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
        grouped: Dict[str, List[Dict[str, Any]]] = {}
        for row in reviewed_records:
            c_code = sanitize_cell(row.get("course_code") or meta.get("course_code"))
            if not c_code:
                continue
            grouped.setdefault(c_code, []).append(row)

        created_syllabi = 0
        for c_code, rows in grouped.items():
            course = courses.get(c_code)
            if not course:
                raise ValueError(f"Referenced course_code '{c_code}' does not exist in {workspace} workspace.")
            b_code = sanitize_cell(rows[0].get("batch_code") or meta.get("batch_code"))
            batch = batches.get(b_code)
            fac_link = db.query(FacultyCourse).filter(FacultyCourse.course_id == course.id).first()
            syl = Syllabus(
                department=course.department,
                year_of_study=batch.year if batch else 2,
                batch_id=batch.id if batch else course.batch_id,
                course_id=course.id,
                faculty_id=fac_link.faculty_id if fac_link else None,
                title=f"{course.course_code} — {course.name} ({doc.filename})",
                workspace=workspace,
                is_synthetic=(workspace == "demo"),
            )
            db.add(syl)
            db.flush()
            units_map: Dict[int, SyllabusUnit] = {}
            total_hrs = 0.0
            for r in rows:
                u_num = int(r.get("unit_number") or 1)
                if u_num not in units_map:
                    u = SyllabusUnit(
                        syllabus_id=syl.id,
                        unit_number=u_num,
                        title=sanitize_cell(r.get("unit_title")) or f"Unit {u_num}",
                        planned_hours=0.0,
                    )
                    db.add(u)
                    db.flush()
                    units_map[u_num] = u
                hrs = float(r.get("planned_hours") or 2.0)
                total_hrs += hrs
                units_map[u_num].planned_hours += hrs
                db.add(
                    SyllabusTopic(
                        unit_id=units_map[u_num].id,
                        title=sanitize_cell(r.get("topic_title") or r.get("title") or f"Topic {u_num}"),
                        planned_hours=hrs,
                        planned_completion_date=sanitize_cell(r.get("planned_completion_date")) or None,
                    )
                )
            syl.total_planned_hours = max(1.0, total_hrs)
            created_syllabi += 1
        doc.status = "committed"
        record_audit(db, action="COMMIT_MULTIMODAL_SYLLABUS", entity_type="imported_document", entity_id=doc.id, actor=actor.full_name, summary=f"Committed {created_syllabi} syllabi from '{doc.filename}'", workspace=workspace)
        db.commit()
        return {"committed": True, "import_kind": "syllabus", "created_syllabi": created_syllabi}

    # kind == "timetable": Actual TimetableVersion & Allocation creation with conflict checks!
    courses = {c.course_code: c for c in db.query(Course).filter(Course.workspace == workspace).all()}
    batches = {b.batch_code: b for b in db.query(Batch).filter(Batch.workspace == workspace).all()}
    faculty_map = {f.faculty_code: f for f in db.query(Faculty).filter(Faculty.workspace == workspace).all()}
    rooms = {r.room_code: r for r in db.query(Room).filter(Room.workspace == workspace).all()}

    row_errors: List[str] = []
    alloc_dicts: List[Dict[str, Any]] = []
    used_session_ids: set = set()
    slot_seen_sessions: Dict[int, int] = {}

    for idx, r in enumerate(reviewed_records, start=1):
        d_idx = _day_to_index(r.get("day"))
        try:
            period = int(r.get("period"))
        except Exception:
            period = 0
        c_code = sanitize_cell(r.get("course_code"))
        b_code = sanitize_cell(r.get("batch_code"))
        f_code = sanitize_cell(r.get("faculty_code"))
        r_code = sanitize_cell(r.get("room_code"))

        if d_idx is None or period not in PERIODS:
            row_errors.append(f"Row {idx}: invalid day '{r.get('day')}' or period '{r.get('period')}'.")
            continue
        course = courses.get(c_code)
        batch = batches.get(b_code)
        fac = faculty_map.get(f_code)
        room = rooms.get(r_code)
        if not course or not batch or not fac or not room:
            row_errors.append(f"Row {idx}: unresolved code (course={c_code}, batch={b_code}, faculty={f_code}, room={r_code}).")
            continue

        # Find or match a Session for (course, batch, faculty)
        if not db.query(FacultyCourse).filter(FacultyCourse.faculty_id == fac.id, FacultyCourse.course_id == course.id).first():
            db.add(FacultyCourse(faculty_id=fac.id, course_id=course.id, is_primary=False))
            db.flush()
        sess_list = (
            db.query(Session)
            .filter(Session.workspace == workspace, Session.course_id == course.id, Session.batch_id == batch.id)
            .order_by(Session.session_index.asc())
            .all()
        )
        chosen_ses = next((s for s in sess_list if s.id not in used_session_ids), None)
        if not chosen_ses:
            next_idx = len(sess_list) + 1
            chosen_ses = Session(
                session_code=f"IMP-{course.course_code}-{batch.batch_code}-{uuid.uuid4().hex[:4]}-{next_idx}",
                course_id=course.id,
                batch_id=batch.id,
                faculty_id=fac.id,
                session_index=next_idx,
                required_room_type=course.required_room_type,
                required_equipment_json=list(course.required_equipment_json or []),
                is_lab=(course.required_room_type == "laboratory"),
                workspace=workspace,
            )
            db.add(chosen_ses)
            db.flush()
        used_session_ids.add(chosen_ses.id)
        slot_seen_sessions[chosen_ses.id] = chosen_ses.id
        alloc_dicts.append({
            "session_id": chosen_ses.id,
            "course_id": course.id,
            "batch_id": batch.id,
            "faculty_id": fac.id,
            "room_id": room.id,
            "day": d_idx,
            "period": period,
        })

    if row_errors:
        raise ValueError(f"Import blocked: {row_errors[0]}")

    # Run independent validator (detect conflicts honestly; never auto-activate conflicted timetable!)
    val = validate_allocations(db, alloc_dicts, workspace=workspace)
    # Check duplicate room/faculty/batch overlaps explicitly among imported rows even if partial
    conflicts = [e for e in val.errors if not e.startswith("Unallocated mandatory session:")]
    has_conflicts = len(conflicts) > 0
    can_activate = bool(publish_if_valid and not has_conflicts and val.passed)

    if can_activate:
        for pv in db.query(TimetableVersion).filter(TimetableVersion.workspace == workspace, TimetableVersion.is_active == True).all():  # noqa: E712
            pv.is_active = False
            pv.status = "archived"

    max_v = db.query(func.max(TimetableVersion.version_number)).scalar() or 0
    ver = TimetableVersion(
        version_number=max_v + 1,
        label=f"Imported Timetable ({doc.filename})",
        status="active" if can_activate else "draft",
        solver_status="FEASIBLE" if not has_conflicts else "INFEASIBLE",
        objective_score=0.0,
        solve_time_ms=0,
        allocated_count=len(alloc_dicts),
        unallocated_count=max(0, val.metrics.get("unallocated_sessions", 0)),
        hard_violations=len(conflicts),
        soft_penalty=0.0,
        validation_passed=not has_conflicts and val.passed,
        validation_errors_json=conflicts,
        explanation_json={
            "mode": "imported_timetable",
            "source_filename": doc.filename,
            "extractor_mode": doc.extractor_mode,
            "conflicts_detected": conflicts,
        },
        weights_json={},
        created_by=actor.full_name,
        edit_notes=f"Imported from {doc.filename}",
        is_active=can_activate,
        workspace=workspace,
        activated_at=datetime.now(timezone.utc) if can_activate else None,
    )
    db.add(ver)
    db.flush()

    for item in alloc_dicts:
        db.add(
            Allocation(
                version_id=ver.id,
                session_id=item["session_id"],
                course_id=item["course_id"],
                batch_id=item["batch_id"],
                faculty_id=item["faculty_id"],
                room_id=item["room_id"],
                day=item["day"],
                period=item["period"],
                is_changed=False,
                change_reason=f"Imported from {doc.filename}",
            )
        )

    doc.status = "committed" if can_activate else "draft_saved"
    record_audit(
        db,
        action="IMPORT_TIMETABLE_VERSION",
        entity_type="timetable_version",
        entity_id=ver.id,
        actor=actor.full_name,
        summary=f"Imported Timetable v{ver.version_number} ({ver.status}) — {len(alloc_dicts)} slots, {len(conflicts)} conflict(s)",
        workspace=workspace,
    )
    db.commit()
    return {
        "committed": True,
        "import_kind": "timetable",
        "version_id": ver.id,
        "version_number": ver.version_number,
        "status": ver.status,
        "activated": ver.is_active,
        "conflicts": conflicts,
    }
