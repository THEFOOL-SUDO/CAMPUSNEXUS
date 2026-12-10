import csv
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from typing import Any, Dict, List

from celery.exceptions import SoftTimeLimitExceeded

from app.audit import record_audit
from app.celery_app import celery_app
from app.config import get_settings
from app.database import SessionLocal
from app.models import (
    Allocation,
    BackgroundJob,
    Disruption,
    Faculty,
    PERIODS,
    Room,
)
from app.schemas import (
    DisruptionCreate,
    GenerateRequest,
    RescheduleRequest,
    SolverWeights,
)
from app.services.report_service import (
    REPORT_TYPES,
    generate_csv_report,
    generate_pdf_report,
)
from app.services.timetable_service import (
    _find_affected_allocations,
    _persist_version_from_solve,
    create_disruption_record,
    get_active_version,
    serialize_allocation,
    serialize_disruption,
    serialize_version,
)
from app.solver.scheduler import solve_timetable


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# Overridable in tests so Celery eager mode can share the test SQLite session factory
_SESSION_FACTORY = SessionLocal


def set_task_session_factory(factory) -> None:
    global _SESSION_FACTORY
    _SESSION_FACTORY = factory


def _claim_job(db, job_uuid: str, initial_stage: str) -> BackgroundJob | None:
    updated = (
        db.query(BackgroundJob)
        .filter(BackgroundJob.job_uuid == job_uuid, BackgroundJob.status == "QUEUED")
        .update(
            {
                "status": "RUNNING",
                "stage": initial_stage,
                "started_at": utcnow(),
            },
            synchronize_session=False,
        )
    )
    db.commit()
    if updated == 0:
        return None
    return db.query(BackgroundJob).filter(BackgroundJob.job_uuid == job_uuid).first()


def _update_stage(db, job: BackgroundJob, status: str, stage: str) -> None:
    job.status = status
    job.stage = stage
    db.commit()


def _fail_job(db, job: BackgroundJob, error_message: str, result_json: Dict[str, Any] | None = None) -> Dict[str, Any]:
    job.status = "FAILED"
    job.stage = "Failed — safety checks preserved active state"
    job.error_message = error_message
    if result_json is not None:
        job.result_json = result_json
    job.completed_at = utcnow()
    db.commit()
    return {"job_uuid": job.job_uuid, "status": "FAILED", "error": error_message, "result": result_json}


@celery_app.task(bind=True, name="campusnexus.generate_timetable", max_retries=0)
def task_generate_timetable(self, job_uuid: str) -> Dict[str, Any]:
    db = _SESSION_FACTORY()
    job = None
    try:
        job = _claim_job(db, job_uuid, "Building OR-Tools CP-SAT optimization model")
        if not job:
            return {"skipped": True, "reason": "Job already claimed or cancelled"}

        payload = job.payload_json or {}
        req = GenerateRequest(**payload)
        active = get_active_version(db)

        _update_stage(db, job, "RUNNING", f"Solving CP-SAT constraints (timeout {req.timeout_seconds}s)")
        solve_out = solve_timetable(
            db,
            weights=req.weights,
            timeout_seconds=req.timeout_seconds,
        )

        _update_stage(db, job, "VALIDATING", "Running independent 9-constraint schedule validator")
        version = _persist_version_from_solve(
            db,
            label=req.label,
            solve_out=solve_out,
            weights=req.weights,
            activate=req.activate_if_valid,
            parent_version_id=active.id if active else None,
        )
        if job.created_at and job.started_at:
            from app.models import OptimizationMetricSnapshot
            c_t = job.created_at if job.created_at.tzinfo else job.created_at.replace(tzinfo=timezone.utc)
            s_t = job.started_at if job.started_at.tzinfo else job.started_at.replace(tzinfo=timezone.utc)
            wait_ms = max(0, int((s_t - c_t).total_seconds() * 1000))
            snap = (
                db.query(OptimizationMetricSnapshot)
                .filter(OptimizationMetricSnapshot.version_id == version.id)
                .order_by(OptimizationMetricSnapshot.id.desc())
                .first()
            )
            if snap:
                snap.queue_wait_ms = wait_ms

        is_valid = (
            solve_out.solver_status in ("OPTIMAL", "FEASIBLE")
            and solve_out.validation is not None
            and solve_out.validation.passed
        )

        record_audit(
            db,
            action="ASYNC_GENERATE_TIMETABLE" if is_valid else "ASYNC_GENERATE_TIMETABLE_FAILED",
            entity_type="timetable_version",
            entity_id=version.id,
            actor=job.created_by,
            summary=(
                f"[Celery Job {job.job_uuid[:8]}] Timetable v{version.version_number} ({version.solver_status}) — "
                f"{version.allocated_count} allocated, {version.hard_violations} violations"
            ),
            details={"job_uuid": job.job_uuid, "solver_status": version.solver_status, "activated": version.is_active},
        )
        db.commit()

        result_payload = {
            "version_id": version.id,
            "version_number": version.version_number,
            "solver_status": version.solver_status,
            "validation_passed": version.validation_passed,
            "allocated_count": version.allocated_count,
            "unallocated_count": version.unallocated_count,
            "hard_violations": version.hard_violations,
            "solve_time_ms": version.solve_time_ms,
            "is_active": version.is_active,
            "active_preserved": True,
            "explanation": version.explanation_json,
            "route": "/timetable" if version.is_active else "/scheduler",
        }

        if not is_valid:
            reasons = (version.explanation_json or {}).get("infeasibility_reasons") or version.validation_errors_json or [
                f"Solver status {version.solver_status} failed validation."
            ]
            return _fail_job(
                db,
                job,
                f"Optimization ended with {version.solver_status}: {reasons[0]} (Active timetable preserved)",
                result_json=result_payload,
            )

        job.status = "COMPLETED"
        job.stage = f"Completed — v{version.version_number} ({version.solver_status}) validated"
        job.result_json = result_payload
        job.completed_at = utcnow()
        db.commit()
        return result_payload

    except SoftTimeLimitExceeded:
        if job:
            return _fail_job(db, job, "Celery task exceeded soft time limit; active timetable preserved.")
        raise
    except Exception as exc:
        db.rollback()
        if job:
            return _fail_job(db, job, f"Worker execution error: {exc}")
        raise
    finally:
        db.close()


@celery_app.task(bind=True, name="campusnexus.emergency_reschedule", max_retries=0)
def task_emergency_reschedule(self, job_uuid: str) -> Dict[str, Any]:
    db = _SESSION_FACTORY()
    job = None
    try:
        job = _claim_job(db, job_uuid, "Analyzing disruption & loading active baseline schedule")
        if not job:
            return {"skipped": True, "reason": "Job already claimed or cancelled"}

        payload = job.payload_json or {}
        req = RescheduleRequest(**payload)
        active = get_active_version(db)
        if not active:
            return _fail_job(db, job, "No active timetable exists. Generate an initial timetable first.")

        disruption = None
        if req.disruption_id:
            disruption = db.query(Disruption).filter(Disruption.id == req.disruption_id).first()
            if not disruption:
                return _fail_job(db, job, f"Disruption ID {req.disruption_id} not found.")
        elif req.disruption:
            created = create_disruption_record(db, DisruptionCreate(**req.disruption.model_dump()), actor=job.created_by)
            disruption = db.query(Disruption).filter(Disruption.id == created["id"]).first()
        else:
            open_dis = db.query(Disruption).filter(Disruption.status.in_(["open", "proposed"])).all()
            if not open_dis:
                return _fail_job(db, job, "No open disruption found to reschedule.")
            disruption = open_dis[-1]

        baseline_allocs = db.query(Allocation).filter(Allocation.version_id == active.id).all()
        baseline_map = {a.session_id: (a.room_id, a.day, a.period) for a in baseline_allocs}
        active_disruptions = db.query(Disruption).filter(Disruption.status.in_(["open", "proposed"])).all()
        if disruption and disruption not in active_disruptions:
            active_disruptions.append(disruption)

        _update_stage(db, job, "RUNNING", f"Solving minimum-disruption CP-SAT for {disruption.resource_label}")
        solve_out = solve_timetable(
            db,
            weights=req.weights,
            timeout_seconds=req.timeout_seconds,
            baseline_allocations=baseline_map,
            disruptions=active_disruptions,
        )

        _update_stage(db, job, "VALIDATING", "Verifying zero hard-constraint violations on recovery schedule")
        is_valid = (
            solve_out.solver_status in ("OPTIMAL", "FEASIBLE")
            and solve_out.validation is not None
            and solve_out.validation.passed
        )

        proposed_version = _persist_version_from_solve(
            db,
            label=f"Emergency Reschedule — {disruption.resource_label}",
            solve_out=solve_out,
            weights=req.weights,
            activate=(req.auto_approve and is_valid),
            parent_version_id=active.id,
            status_override=("failed" if not is_valid else ("active" if req.auto_approve else "draft")),
        )

        if is_valid:
            disruption.proposed_version_id = proposed_version.id
            if req.auto_approve:
                disruption.status = "resolved"
                disruption.resolved_version_id = proposed_version.id
                disruption.resolved_at = utcnow()
            else:
                disruption.status = "proposed"
        else:
            disruption.status = "failed"
            disruption.proposed_version_id = proposed_version.id

        record_audit(
            db,
            action="ASYNC_EMERGENCY_RESCHEDULE" if is_valid else "ASYNC_EMERGENCY_RESCHEDULE_FAILED",
            entity_type="timetable_version",
            entity_id=proposed_version.id,
            actor=job.created_by,
            summary=(
                f"[Celery Job {job.job_uuid[:8]}] Reschedule v{proposed_version.version_number} "
                f"({proposed_version.solver_status}) for {disruption.resource_label}"
            ),
            details={"job_uuid": job.job_uuid, "disruption_id": disruption.id, "active_preserved": True},
        )
        db.commit()

        room_map = {r.id: r for r in db.query(Room).all()}
        proposed_data = serialize_version(db, proposed_version, include_allocations=True)
        changed_allocs = [a for a in proposed_data.get("allocations", []) if a["is_changed"]]
        affected_before = _find_affected_allocations(db, active, disruption)

        reschedule_payload = {
            "success": is_valid,
            "active_preserved": True,
            "baseline_version": serialize_version(db, active, include_allocations=False),
            "proposed_version": proposed_data,
            "disruption": serialize_disruption(db, disruption),
            "before_affected": [serialize_allocation(a, room_map) for a in affected_before],
            "after_changed": changed_allocs,
            "changed_count": len(changed_allocs),
            "preserved_count": max(0, proposed_version.allocated_count - len(changed_allocs)),
            "route": "/rescheduling",
        }

        if not is_valid:
            reasons = (proposed_version.explanation_json or {}).get("infeasibility_reasons") or [
                f"Solver status {proposed_version.solver_status}"
            ]
            return _fail_job(
                db,
                job,
                f"Rescheduling returned {proposed_version.solver_status}: {reasons[0]} (Active schedule preserved)",
                result_json=reschedule_payload,
            )

        job.status = "COMPLETED"
        job.stage = f"Completed — v{proposed_version.version_number} proposed ({len(changed_allocs)} shifted)"
        job.result_json = reschedule_payload
        job.completed_at = utcnow()
        db.commit()
        return {"job_uuid": job.job_uuid, "status": "COMPLETED", "version_id": proposed_version.id}

    except SoftTimeLimitExceeded:
        if job:
            return _fail_job(db, job, "Rescheduling exceeded worker soft time limit; active schedule preserved.")
        raise
    except Exception as exc:
        db.rollback()
        if job:
            return _fail_job(db, job, f"Worker error: {exc}")
        raise
    finally:
        db.close()


@celery_app.task(bind=True, name="campusnexus.what_if_simulation", max_retries=0)
def task_what_if_simulation(self, job_uuid: str) -> Dict[str, Any]:
    db = _SESSION_FACTORY()
    job = None
    try:
        job = _claim_job(db, job_uuid, "Preparing isolated What-If simulation environment")
        if not job:
            return {"skipped": True}

        payload = job.payload_json or {}
        room_ids: List[int] = payload.get("room_ids", [])
        faculty_ids: List[int] = payload.get("faculty_ids", [])
        timeout_sec: int = int(payload.get("timeout_seconds", 15))
        weights = SolverWeights(**(payload.get("weights") or {}))

        active = get_active_version(db)
        baseline_map = None
        if active:
            baseline_allocs = db.query(Allocation).filter(Allocation.version_id == active.id).all()
            baseline_map = {a.session_id: (a.room_id, a.day, a.period) for a in baseline_allocs}

        # Construct purely in-memory synthetic Disruption objects (never persisted to DB!)
        sim_disruptions: List[Disruption] = list(
            db.query(Disruption).filter(Disruption.status.in_(["open", "proposed"])).all()
        )
        for rid in room_ids:
            sim_disruptions.append(
                Disruption(
                    title=f"Sim Room #{rid}",
                    disruption_type="maintenance",
                    resource_type="room",
                    resource_id=rid,
                    resource_label=f"Room#{rid}",
                    reason="What-if hypothetical outage",
                    severity="high",
                    start_day=0,
                    end_day=4,
                    affected_periods_json=list(PERIODS),
                    status="open",
                )
            )
        for fid in faculty_ids:
            sim_disruptions.append(
                Disruption(
                    title=f"Sim Faculty #{fid}",
                    disruption_type="faculty_leave",
                    resource_type="faculty",
                    resource_id=fid,
                    resource_label=f"Faculty#{fid}",
                    reason="What-if hypothetical leave",
                    severity="high",
                    start_day=0,
                    end_day=4,
                    affected_periods_json=list(PERIODS),
                    status="open",
                )
            )

        _update_stage(db, job, "RUNNING", "Running non-destructive OR-Tools What-If simulation")
        solve_out = solve_timetable(
            db,
            weights=weights,
            timeout_seconds=timeout_sec,
            baseline_allocations=baseline_map,
            disruptions=sim_disruptions,
        )

        _update_stage(db, job, "VALIDATING", "Evaluating simulated constraint compliance")
        feasible = solve_out.solver_status in ("OPTIMAL", "FEASIBLE") and bool(
            solve_out.validation and solve_out.validation.passed
        )
        changed_details = (solve_out.explanation or {}).get("changed_details", [])
        result_payload = {
            "simulation_title": payload.get("title", "What-If Simulation"),
            "feasible": feasible,
            "solver_status": solve_out.solver_status,
            "solve_time_ms": solve_out.solve_time_ms,
            "allocated_count": solve_out.allocated_count,
            "unallocated_count": solve_out.unallocated_count,
            "changed_count": len(changed_details),
            "preserved_count": max(0, solve_out.allocated_count - len(changed_details)),
            "changed_details": changed_details[:20],
            "infeasibility_reasons": (solve_out.explanation or {}).get("infeasibility_reasons", []),
            "non_destructive": True,
            "route": "/jobs",
        }

        job.status = "COMPLETED"
        job.stage = f"Simulation finished — {solve_out.solver_status} ({len(changed_details)} session shifts)"
        job.result_json = result_payload
        job.completed_at = utcnow()
        db.commit()
        return result_payload

    except Exception as exc:
        db.rollback()
        if job:
            return _fail_job(db, job, f"Simulation failed: {exc}")
        raise
    finally:
        db.close()


@celery_app.task(bind=True, name="campusnexus.generate_report", max_retries=0)
def task_generate_report(self, job_uuid: str) -> Dict[str, Any]:
    db = _SESSION_FACTORY()
    job = None
    try:
        job = _claim_job(db, job_uuid, "Aggregating campus telemetry for report export")
        if not job:
            return {"skipped": True}

        payload = job.payload_json or {}
        report_type = payload.get("report_type", "weekly_timetable")
        fmt = payload.get("format", "pdf")
        if report_type not in REPORT_TYPES:
            return _fail_job(db, job, f"Unsupported report_type '{report_type}'.")

        _update_stage(db, job, "RUNNING", f"Rendering {REPORT_TYPES[report_type]} ({fmt.upper()})")
        content = generate_csv_report(db, report_type) if fmt == "csv" else generate_pdf_report(db, report_type)

        settings = get_settings()
        out_dir = Path(settings.REPORT_OUTPUT_DIR)
        out_dir.mkdir(parents=True, exist_ok=True)
        filename = f"campusnexus_{report_type}_{job_uuid[:8]}.{fmt}"
        out_path = out_dir / filename
        out_path.write_bytes(content)

        record_audit(
            db,
            action="ASYNC_EXPORT_REPORT",
            entity_type="report",
            actor=job.created_by,
            summary=f"[Celery Job {job.job_uuid[:8]}] Generated {REPORT_TYPES[report_type]} ({fmt.upper()})",
            details={"filename": filename, "bytes": len(content)},
        )

        result_payload = {
            "report_type": report_type,
            "format": fmt,
            "filename": filename,
            "bytes": len(content),
            "download_url": f"/api/jobs/{job.job_uuid}/download",
            "route": "/reports",
        }
        job.status = "COMPLETED"
        job.stage = f"Report ready ({filename}, {len(content)} bytes)"
        job.result_json = result_payload
        job.completed_at = utcnow()
        db.commit()
        return result_payload

    except Exception as exc:
        db.rollback()
        if job:
            return _fail_job(db, job, f"Report generation failed: {exc}")
        raise
    finally:
        db.close()


@celery_app.task(bind=True, name="campusnexus.bulk_import", max_retries=0)
def task_bulk_import(self, job_uuid: str) -> Dict[str, Any]:
    db = _SESSION_FACTORY()
    job = None
    try:
        job = _claim_job(db, job_uuid, "Validating CSV bulk import rows")
        if not job:
            return {"skipped": True}

        payload = job.payload_json or {}
        entity_type = payload.get("entity_type")
        csv_content = payload.get("csv_content", "")
        reader = csv.DictReader(StringIO(csv_content.strip()))
        rows = list(reader)
        if not rows:
            return _fail_job(db, job, "CSV content contains zero data rows.")

        imported = 0
        skipped = 0

        if entity_type == "rooms":
            required_cols = {"room_code", "name", "building", "capacity"}
            if not required_cols.issubset(set(reader.fieldnames or [])):
                return _fail_job(db, job, f"Rooms CSV missing required headers: {sorted(required_cols)}")

            _update_stage(db, job, "VALIDATING", f"Importing {len(rows)} room record(s) in atomic transaction")
            for row in rows:
                code = (row.get("room_code") or "").strip()
                if not code:
                    raise ValueError("Encountered empty room_code in CSV.")
                if db.query(Room).filter(Room.room_code == code).first():
                    skipped += 1
                    continue
                cap = int(row.get("capacity") or 60)
                if cap < 5 or cap > 500:
                    raise ValueError(f"Invalid capacity {cap} for {code}.")
                r = Room(
                    room_code=code,
                    name=(row.get("name") or code).strip(),
                    building=(row.get("building") or "Academic Block A").strip(),
                    floor=int(row.get("floor") or 1),
                    capacity=cap,
                    room_type=(row.get("room_type") or "classroom").strip(),
                    is_available=True,
                    is_synthetic=False,
                )
                db.add(r)
                imported += 1

        elif entity_type == "faculty":
            required_cols = {"faculty_code", "name", "email", "department"}
            if not required_cols.issubset(set(reader.fieldnames or [])):
                return _fail_job(db, job, f"Faculty CSV missing required headers: {sorted(required_cols)}")

            _update_stage(db, job, "VALIDATING", f"Importing {len(rows)} faculty record(s) in atomic transaction")
            for row in rows:
                code = (row.get("faculty_code") or "").strip()
                if not code:
                    raise ValueError("Encountered empty faculty_code in CSV.")
                if db.query(Faculty).filter(Faculty.faculty_code == code).first():
                    skipped += 1
                    continue
                f = Faculty(
                    faculty_code=code,
                    name=(row.get("name") or code).strip(),
                    email=(row.get("email") or f"{code.lower()}@campusnexus.edu").strip(),
                    department=(row.get("department") or "CSE").strip(),
                    specialization=(row.get("specialization") or "General").strip(),
                    max_workload=int(row.get("max_workload") or 16),
                    is_active=True,
                    is_synthetic=False,
                )
                db.add(f)
                imported += 1
        else:
            return _fail_job(db, job, f"Unsupported bulk import entity_type '{entity_type}'.")

        record_audit(
            db,
            action="ASYNC_BULK_IMPORT",
            entity_type=entity_type,
            actor=job.created_by,
            summary=f"[Celery Job {job.job_uuid[:8]}] Bulk imported {imported} {entity_type} ({skipped} skipped)",
            details={"imported": imported, "skipped": skipped},
        )
        result_payload = {
            "entity_type": entity_type,
            "imported": imported,
            "skipped": skipped,
            "total_rows": len(rows),
            "route": "/resources" if entity_type == "rooms" else "/faculty",
        }
        job.status = "COMPLETED"
        job.stage = f"Imported {imported} {entity_type} record(s) ({skipped} duplicate skipped)"
        job.result_json = result_payload
        job.completed_at = utcnow()
        db.commit()
        return result_payload

    except Exception as exc:
        db.rollback()
        if job:
            return _fail_job(db, job, f"Bulk import rolled back: {exc}")
        raise
    finally:
        db.close()


@celery_app.task(bind=True, name="campusnexus.multi_sheet_import", max_retries=0)
def task_multi_sheet_import(self, job_uuid: str) -> Dict[str, Any]:
    import base64
    from app.services.import_service import execute_multi_sheet_import, parse_uploaded_workbook

    db = _SESSION_FACTORY()
    job = None
    try:
        job = _claim_job(db, job_uuid, "Parsing uploaded workbook securely")
        if not job:
            return {"skipped": True}
        payload = job.payload_json or {}
        content = base64.b64decode(payload["content_b64"])
        sheets = parse_uploaded_workbook(payload["filename"], content)
        _update_stage(db, job, "VALIDATING", "Validating rows & foreign keys in atomic transaction")
        res = execute_multi_sheet_import(
            db=db,
            filename=payload["filename"],
            sheets=sheets,
            workspace=payload.get("workspace", "real"),
            uploader=job.created_by,
            dry_run=False,
            duplicate_policy=payload.get("duplicate_policy", "skip"),
            sheet_configs=payload.get("sheet_configs", {}),
        )
        if not res["committed"]:
            return _fail_job(db, job, f"Validation failed ({res['summary']['errors']} error(s)); rolled back.", result_json=res)
        job.status = "COMPLETED"
        job.stage = f"Committed {res['summary']['created']} created / {res['summary']['updated']} updated"
        job.result_json = {**res, "route": "/imports"}
        job.completed_at = utcnow()
        db.commit()
        return job.result_json
    except Exception as exc:
        db.rollback()
        if job:
            return _fail_job(db, job, f"Multi-sheet import failed: {exc}")
        raise
    finally:
        db.close()


@celery_app.task(bind=True, name="campusnexus.daily_0600_sync", max_retries=0)
def task_daily_0600_sync(self, workspace: str = "demo", sync_date: str | None = None) -> Dict[str, Any]:
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from app.services.daily_sync_service import run_daily_0600_sync

    db = _SESSION_FACTORY()
    try:
        target_date = sync_date or datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()
        result = run_daily_0600_sync(
            db,
            sync_date=target_date,
            workspace=workspace,
            triggered_by="celery_beat_0600_ist",
            force=False,
        )
        return result
    except Exception as exc:
        db.rollback()
        return {"error": str(exc), "workspace": workspace}
    finally:
        db.close()
