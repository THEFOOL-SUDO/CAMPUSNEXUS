import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

import redis
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session as DBSession

from app.celery_app import celery_app
from app.config import get_settings
from app.database import get_db
from app.models import BackgroundJob
from app.schemas import (
    AsyncGenerateJobRequest,
    AsyncReportJobRequest,
    AsyncRescheduleJobRequest,
    BulkImportJobRequest,
    WhatIfSimulationRequest,
)
from app.tasks import (
    task_bulk_import,
    task_emergency_reschedule,
    task_generate_report,
    task_generate_timetable,
    task_what_if_simulation,
)

router = APIRouter(prefix="/api/jobs", tags=["Background Jobs (Redis + Celery)"])


def _serialize_job(job: BackgroundJob) -> Dict[str, Any]:
    return {
        "id": job.id,
        "job_uuid": job.job_uuid,
        "task_type": job.task_type,
        "celery_task_id": job.celery_task_id,
        "status": job.status,
        "stage": job.stage,
        "idempotency_key": job.idempotency_key,
        "payload": job.payload_json,
        "result": job.result_json,
        "error_message": job.error_message,
        "created_by": job.created_by,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
    }


def _check_redis_and_workers() -> Dict[str, Any]:
    settings = get_settings()
    redis_ok = False
    redis_error = None
    workers_online = 0
    worker_names = []

    try:
        client = redis.Redis.from_url(settings.CELERY_BROKER_URL, socket_connect_timeout=1.5, socket_timeout=1.5)
        redis_ok = bool(client.ping())
    except Exception as exc:
        redis_error = str(exc)

    if redis_ok:
        try:
            insp = celery_app.control.inspect(timeout=1.0)
            pong = insp.ping() or {}
            worker_names = list(pong.keys())
            workers_online = len(worker_names)
        except Exception:
            workers_online = 0

    status = "healthy" if (redis_ok and workers_online > 0) else ("degraded" if redis_ok else "unavailable")
    return {
        "status": status,
        "redis_reachable": redis_ok,
        "redis_error": redis_error,
        "broker_url": settings.CELERY_BROKER_URL.split("@")[-1],
        "workers_online": workers_online,
        "worker_names": worker_names,
    }


def _enqueue_job(
    db: DBSession,
    task_type: str,
    celery_task,
    payload: Dict[str, Any],
    idempotency_key: Optional[str] = None,
    lock_concurrent_scheduling: bool = False,
) -> BackgroundJob:
    # 1. Idempotency check
    if idempotency_key:
        existing = (
            db.query(BackgroundJob)
            .filter(
                BackgroundJob.idempotency_key == idempotency_key,
                BackgroundJob.status.in_(["QUEUED", "RUNNING", "VALIDATING", "COMPLETED"]),
            )
            .order_by(BackgroundJob.id.desc())
            .first()
        )
        if existing:
            return existing

    # 2. Prevent unsafe concurrent timetable optimization / activation runs
    if lock_concurrent_scheduling:
        active_sched = (
            db.query(BackgroundJob)
            .filter(
                BackgroundJob.task_type.in_(["generate_timetable", "emergency_reschedule"]),
                BackgroundJob.status.in_(["QUEUED", "RUNNING", "VALIDATING"]),
            )
            .first()
        )
        if active_sched:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Another optimization job ({active_sched.job_uuid}) is already {active_sched.status}. "
                    "Concurrent solver runs are blocked to protect timetable integrity."
                ),
            )

    job_uuid = str(uuid.uuid4())
    job = BackgroundJob(
        job_uuid=job_uuid,
        task_type=task_type,
        status="QUEUED",
        stage="Queued in Redis broker",
        idempotency_key=idempotency_key,
        payload_json=payload,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    try:
        async_res = celery_task.apply_async(args=[job_uuid], task_id=job_uuid)
        job.celery_task_id = async_res.id
        db.commit()
        db.refresh(job)
        return job
    except Exception as exc:
        job.status = "FAILED"
        job.stage = "Broker enqueue failed"
        job.error_message = f"Redis message broker unavailable: {exc}"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(
            status_code=503,
            detail=f"Redis broker unavailable while queueing {task_type}. Persistent job {job_uuid} recorded as FAILED.",
        )


@router.get("/health")
def api_jobs_health():
    return _check_redis_and_workers()


@router.get("")
def api_list_jobs(limit: int = Query(default=50, ge=1, le=200), db: DBSession = Depends(get_db)):
    jobs = db.query(BackgroundJob).order_by(BackgroundJob.id.desc()).limit(limit).all()
    return [_serialize_job(j) for j in jobs]


@router.get("/{job_uuid}")
def api_get_job(job_uuid: str, db: DBSession = Depends(get_db)):
    job = db.query(BackgroundJob).filter(BackgroundJob.job_uuid == job_uuid).first()
    if not job:
        raise HTTPException(status_code=404, detail="Background job not found.")
    return _serialize_job(job)


@router.post("/timetable/generate", status_code=202)
def api_async_generate_timetable(req: AsyncGenerateJobRequest, db: DBSession = Depends(get_db)):
    job = _enqueue_job(
        db,
        task_type="generate_timetable",
        celery_task=task_generate_timetable,
        payload=req.model_dump(exclude={"idempotency_key"}),
        idempotency_key=req.idempotency_key,
        lock_concurrent_scheduling=True,
    )
    return _serialize_job(job)


@router.post("/timetable/reschedule", status_code=202)
def api_async_reschedule(req: AsyncRescheduleJobRequest, db: DBSession = Depends(get_db)):
    job = _enqueue_job(
        db,
        task_type="emergency_reschedule",
        celery_task=task_emergency_reschedule,
        payload=req.model_dump(exclude={"idempotency_key"}),
        idempotency_key=req.idempotency_key,
        lock_concurrent_scheduling=True,
    )
    return _serialize_job(job)


@router.post("/simulate", status_code=202)
def api_async_what_if(req: WhatIfSimulationRequest, db: DBSession = Depends(get_db)):
    job = _enqueue_job(
        db,
        task_type="what_if_simulation",
        celery_task=task_what_if_simulation,
        payload=req.model_dump(exclude={"idempotency_key"}),
        idempotency_key=req.idempotency_key,
        lock_concurrent_scheduling=False,
    )
    return _serialize_job(job)


@router.post("/reports", status_code=202)
def api_async_report(req: AsyncReportJobRequest, db: DBSession = Depends(get_db)):
    job = _enqueue_job(
        db,
        task_type="generate_report",
        celery_task=task_generate_report,
        payload=req.model_dump(exclude={"idempotency_key"}),
        idempotency_key=req.idempotency_key,
        lock_concurrent_scheduling=False,
    )
    return _serialize_job(job)


@router.post("/import", status_code=202)
def api_async_bulk_import(req: BulkImportJobRequest, db: DBSession = Depends(get_db)):
    job = _enqueue_job(
        db,
        task_type="bulk_import",
        celery_task=task_bulk_import,
        payload=req.model_dump(exclude={"idempotency_key"}),
        idempotency_key=req.idempotency_key,
        lock_concurrent_scheduling=False,
    )
    return _serialize_job(job)


@router.post("/{job_uuid}/cancel")
def api_cancel_job(job_uuid: str, db: DBSession = Depends(get_db)):
    job = db.query(BackgroundJob).filter(BackgroundJob.job_uuid == job_uuid).first()
    if not job:
        raise HTTPException(status_code=404, detail="Background job not found.")
    if job.status != "QUEUED":
        raise HTTPException(
            status_code=409,
            detail=f"Cannot safely cancel job in '{job.status}' state; only QUEUED jobs can be cancelled cleanly.",
        )

    try:
        if job.celery_task_id:
            celery_app.control.revoke(job.celery_task_id, terminate=False)
    except Exception:
        pass

    job.status = "CANCELLED"
    job.stage = "Cancelled by administrator prior to worker execution"
    job.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(job)
    return _serialize_job(job)


@router.get("/{job_uuid}/download")
def api_download_job_artifact(job_uuid: str, db: DBSession = Depends(get_db)):
    job = db.query(BackgroundJob).filter(BackgroundJob.job_uuid == job_uuid).first()
    if not job or job.status != "COMPLETED" or not job.result_json:
        raise HTTPException(status_code=404, detail="Completed report artifact not found for this job.")
    filename = job.result_json.get("filename")
    if not filename:
        raise HTTPException(status_code=404, detail="No downloadable artifact associated with this job.")

    settings = get_settings()
    file_path = (Path(settings.REPORT_OUTPUT_DIR) / filename).resolve()
    base_dir = Path(settings.REPORT_OUTPUT_DIR).resolve()
    if not str(file_path).startswith(str(base_dir)) or not file_path.exists():
        raise HTTPException(status_code=404, detail="Report file not found on disk.")

    media_type = "text/csv; charset=utf-8" if filename.endswith(".csv") else "application/pdf"
    return FileResponse(path=str(file_path), media_type=media_type, filename=filename)
