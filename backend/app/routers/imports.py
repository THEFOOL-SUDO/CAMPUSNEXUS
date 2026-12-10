import base64
import csv
import json
import uuid
from io import StringIO
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, require_roles
from app.routers.jobs import _check_redis_and_workers
from app.database import get_db
from app.models import BackgroundJob, ImportBatch
from app.services.import_service import (
    ENTITY_SCHEMAS,
    build_template_xlsx,
    build_workspace_export_xlsx,
    compute_smart_import_diff,
    execute_multi_sheet_import,
    parse_uploaded_workbook,
)
from app.tasks import task_multi_sheet_import
from app.workspace import get_workspace

router = APIRouter(prefix="/api/imports", tags=["Data Imports & Exports"])


@router.get("/schemas")
def get_import_schemas():
    return {"entities": ENTITY_SCHEMAS}


@router.get("/template")
def download_import_template(
    format: str = Query(default="xlsx", pattern="^(xlsx|csv)$"),
):
    if format == "csv":
        csv_text = (
            "room_code,name,building,floor,capacity,room_type,equipment\n"
            "R-101,Lecture Hall 101,Main Academic Block,1,60,classroom,Projector; Smart Board\n"
            "L-201,AI & Computing Lab,Innovation Wing,2,64,laboratory,GPU Workstations; Linux Dual-Boot\n"
        )
        return Response(
            content=csv_text,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="campusnexus_rooms_template.csv"'},
        )
    data = build_template_xlsx()
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="campusnexus_import_template.xlsx"'},
    )


@router.get("/export")
def export_workspace_workbook(
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    data = build_workspace_export_xlsx(db, workspace)
    fname = f"campusnexus_{workspace}_export.xlsx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/inspect")
async def inspect_workbook(
    file: UploadFile = File(...),
    workspace: str = Depends(get_workspace),
):
    filename = file.filename or "upload.xlsx"
    content = await file.read()
    try:
        sheets = parse_uploaded_workbook(filename, content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    sheets_preview: List[Dict[str, Any]] = []
    total_rows = 0
    for sname, sdata in sheets.items():
        rows = sdata.get("rows", [])
        total_rows += len(rows)
        sheets_preview.append({
            "sheet_name": sname,
            "headers": sdata["headers"],
            "row_count": len(rows),
            "preview_rows": rows[:8],
            "detected_entity": sdata["detected_entity"],
            "suggested_mapping": sdata["suggested_mapping"],
        })

    return {
        "filename": filename,
        "workspace": workspace,
        "total_rows": total_rows,
        "sheets": sheets_preview,
        "schemas": ENTITY_SCHEMAS,
    }


@router.post("/diff-preview")
async def smart_diff_preview(
    file: UploadFile = File(...),
    sheet_configs_json: str = Form(default="{}"),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    filename = file.filename or "upload.xlsx"
    content = await file.read()
    try:
        sheet_configs = json.loads(sheet_configs_json) if sheet_configs_json else {}
        sheets = parse_uploaded_workbook(filename, content)
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return compute_smart_import_diff(db, sheets=sheets, sheet_configs=sheet_configs, workspace=workspace)


@router.post("/commit")
async def commit_workbook_import(
    file: UploadFile = File(...),
    dry_run: bool = Form(default=False),
    duplicate_policy: str = Form(default="skip"),
    sheet_configs_json: str = Form(default="{}"),
    uploader: str = Form(default="Administrator"),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    if duplicate_policy not in ("skip", "update", "fail"):
        raise HTTPException(status_code=400, detail="duplicate_policy must be skip, update, or fail.")
    filename = file.filename or "upload.xlsx"
    content = await file.read()
    try:
        sheet_configs = json.loads(sheet_configs_json) if sheet_configs_json else {}
        sheets = parse_uploaded_workbook(filename, content)
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    total_rows = sum(len(s.get("rows", [])) for s in sheets.values())

    # Route large commits (>150 rows) asynchronously through Celery when broker is online
    if total_rows > 150 and not dry_run:
        status = _check_redis_and_workers()
        if not status["redis_reachable"]:
            raise HTTPException(
                status_code=503,
                detail=f"Large import ({total_rows} rows) requires Redis/Celery broker: {status.get('redis_error')}",
            )
        job_uuid = uuid.uuid4().hex
        job = BackgroundJob(
            job_uuid=job_uuid,
            task_type="multi_sheet_import",
            status="QUEUED",
            stage=f"Queued multi-sheet import ({filename}, {total_rows} rows)",
            payload_json={
                "filename": filename,
                "content_b64": base64.b64encode(content).decode("ascii"),
                "duplicate_policy": duplicate_policy,
                "sheet_configs": sheet_configs,
                "workspace": workspace,
            },
            created_by=uploader,
            workspace=workspace,
        )
        db.add(job)
        db.commit()
        async_res = task_multi_sheet_import.apply_async(args=[job_uuid], task_id=f"import-{job_uuid}")
        job.celery_task_id = async_res.id
        db.commit()
        return JSONResponse(
            status_code=202,
            content={
                "async": True,
                "job_uuid": job_uuid,
                "status": "QUEUED",
                "total_rows": total_rows,
                "workspace": workspace,
            },
        )

    result = execute_multi_sheet_import(
        db=db,
        filename=filename,
        sheets=sheets,
        workspace=workspace,
        uploader=uploader,
        dry_run=dry_run,
        duplicate_policy=duplicate_policy,
        sheet_configs=sheet_configs,
    )
    return {**result, "async": False}


@router.get("/batches")
def list_import_batches(
    limit: int = Query(default=30, ge=1, le=100),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    rows = (
        db.query(ImportBatch)
        .filter(ImportBatch.workspace == workspace)
        .order_by(ImportBatch.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "batch_uuid": b.batch_uuid,
            "workspace": b.workspace,
            "dataset_kind": b.dataset_kind,
            "filename": b.filename,
            "uploader": b.uploader,
            "status": b.status,
            "dry_run": b.dry_run,
            "duplicate_policy": b.duplicate_policy,
            "sheet_names": b.sheet_names_json,
            "summary": b.summary_json,
            "error_count": len([e for e in (b.errors_json or []) if "field" in e and not e.get("message", "").endswith("until linked.")]),
            "created_at": b.created_at.isoformat() if b.created_at else None,
        }
        for b in rows
    ]


@router.get("/batches/{batch_uuid}/errors.csv")
def download_batch_errors_csv(
    batch_uuid: str,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    batch = (
        db.query(ImportBatch)
        .filter(ImportBatch.batch_uuid == batch_uuid, ImportBatch.workspace == workspace)
        .first()
    )
    if not batch:
        raise HTTPException(status_code=404, detail="Import batch not found in active workspace.")

    buf = StringIO()
    writer = csv.writer(buf)
    writer.writerow(["sheet", "row", "field", "value", "message"])
    for err in batch.errors_json or []:
        writer.writerow([
            err.get("sheet", ""),
            err.get("row", ""),
            err.get("field", ""),
            err.get("value", ""),
            err.get("message", ""),
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="import_errors_{batch_uuid[:8]}.csv"'},
    )
