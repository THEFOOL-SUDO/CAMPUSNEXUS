from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.config import get_settings
from app.database import get_db
from app.models import AuditLog, Disruption, SystemSetting, TimetableVersion
from app.schemas import CopilotChatRequest, SettingsUpdate
from app.seed import DEFAULT_WEIGHTS
from app.services.analytics_service import (
    compute_faculty_workload,
    compute_utilization_analytics,
)
from app.services.copilot_service import ask_copilot
from app.services.report_service import (
    REPORT_TYPES,
    generate_csv_report,
    generate_pdf_report,
    generate_xlsx_report,
)
from app.services.timetable_service import get_active_version, serialize_disruption
from app.workspace import get_workspace

router = APIRouter(prefix="/api", tags=["Intelligence, Copilot & Reports"])


@router.get("/health")
def health_check(db: DBSession = Depends(get_db)):
    settings = get_settings()
    meta = db.query(SystemSetting).filter(SystemSetting.key == "dataset_meta").first()
    return {
        "status": "ok",
        "product": settings.APP_NAME,
        "version": settings.VERSION,
        "gemini_configured": settings.gemini_configured,
        "copilot_mode": "gemini_live" if settings.gemini_configured else "deterministic_fallback",
        "dataset_meta": meta.value_json if meta else {"is_synthetic": True},
    }


@router.get("/dashboard")
def get_dashboard(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    util = compute_utilization_analytics(db, workspace=workspace)
    workload = compute_faculty_workload(db, workspace=workspace)
    active = get_active_version(db, workspace=workspace)
    recent_disruptions = (
        db.query(Disruption)
        .filter(Disruption.workspace == workspace)
        .order_by(Disruption.id.desc())
        .limit(5)
        .all()
    )
    recent_logs = (
        db.query(AuditLog)
        .filter(AuditLog.workspace == workspace)
        .order_by(AuditLog.id.desc())
        .limit(10)
        .all()
    )
    meta = db.query(SystemSetting).filter(SystemSetting.key == "dataset_meta").first()

    # Weekly schedule overview per day
    daily_counts = [{"day": row["day"], "sessions": sum(v for k, v in row.items() if k.startswith("P"))} for row in util["heatmap"]]

    return {
        "workspace": workspace,
        "metrics": {
            **util["summary"],
            "scheduling_conflicts": active.hard_violations if active else 0,
            "average_faculty_workload": workload["average_active_workload"],
            "open_disruptions": workload["open_disruptions"],
        },
        "active_timetable": {
            "id": active.id,
            "version_number": active.version_number,
            "label": active.label,
            "solver_status": active.solver_status,
            "solve_time_ms": active.solve_time_ms,
            "validation_passed": active.validation_passed,
            "activated_at": active.activated_at.isoformat() if active.activated_at else None,
        } if active else None,
        "daily_overview": daily_counts,
        "department_demand": util["department_demand"],
        "recent_disruptions": [serialize_disruption(db, d) for d in recent_disruptions],
        "recent_activity": [
            {
                "id": l.id,
                "action": l.action,
                "entity_type": l.entity_type,
                "actor": l.actor,
                "summary": l.summary,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in recent_logs
        ],
        "dataset_meta": (
            meta.value_json
            if (meta and workspace == "demo")
            else {
                "is_synthetic": workspace == "demo",
                "banner": (
                    "Synthetic Demo Dataset — Not Official RMKCET Institutional Data"
                    if workspace == "demo"
                    else "Real Institution Workspace (RMKCET) — Verified/Uploaded Institutional Records Only"
                ),
            }
        ),
    }


@router.get("/analytics/utilization")
def api_utilization(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    return compute_utilization_analytics(db, workspace=workspace)


@router.get("/analytics/workload")
def api_workload(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    return compute_faculty_workload(db, workspace=workspace)


@router.get("/copilot/status")
def api_copilot_status():
    settings = get_settings()
    return {
        "gemini_configured": settings.gemini_configured,
        "mode": "gemini_live" if settings.gemini_configured else "deterministic_fallback",
        "model": settings.GEMINI_MODEL if settings.gemini_configured else "deterministic-intent-engine",
    }


@router.post("/copilot/chat")
def api_copilot_chat(req: CopilotChatRequest, db: DBSession = Depends(get_db)):
    return ask_copilot(db, message=req.message, history=req.history)


@router.get("/reports/summary")
def api_reports_summary(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    util = compute_utilization_analytics(db, workspace=workspace)
    active = get_active_version(db, workspace=workspace)
    disruptions_count = db.query(Disruption).filter(Disruption.workspace == workspace).count()
    versions_count = db.query(TimetableVersion).filter(TimetableVersion.workspace == workspace).count()
    return {
        "available_reports": [
            {"id": key, "title": title, "formats": ["pdf", "csv", "xlsx"]}
            for key, title in REPORT_TYPES.items()
        ],
        "active_version_number": active.version_number if active else None,
        "versions_count": versions_count,
        "disruptions_count": disruptions_count,
        "workspace": workspace,
        "summary": util["summary"],
    }


@router.get("/reports/export")
def api_export_report(
    report_type: str = Query(default="weekly_timetable"),
    format: str = Query(default="pdf", pattern="^(pdf|csv|xlsx)$"),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    if report_type not in REPORT_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported report_type '{report_type}'.")

    filename_base = f"campusnexus_{workspace}_{report_type}"
    if format == "csv":
        content = generate_csv_report(db, report_type, workspace=workspace)
        media_type = "text/csv; charset=utf-8"
        filename = f"{filename_base}.csv"
    elif format == "xlsx":
        content = generate_xlsx_report(db, report_type, workspace=workspace)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        filename = f"{filename_base}.xlsx"
    else:
        content = generate_pdf_report(db, report_type, workspace=workspace)
        media_type = "application/pdf"
        filename = f"{filename_base}.pdf"

    record_audit(
        db,
        "EXPORT_REPORT",
        "report",
        f"Exported {REPORT_TYPES[report_type]} ({format.upper()})",
        details={"report_type": report_type, "format": format},
        workspace=workspace,
    )
    db.commit()

    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/audit-logs")
def api_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    logs = db.query(AuditLog).filter(AuditLog.workspace == workspace).order_by(AuditLog.id.desc()).limit(limit).all()
    return [
        {
            "id": l.id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "actor": l.actor,
            "summary": l.summary,
            "details": l.details_json,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]


@router.get("/settings")
def api_get_settings(db: DBSession = Depends(get_db)):
    settings = get_settings()
    weights_row = db.query(SystemSetting).filter(SystemSetting.key == "solver_weights").first()
    timeout_row = db.query(SystemSetting).filter(SystemSetting.key == "solver_timeout_seconds").first()
    meta_row = db.query(SystemSetting).filter(SystemSetting.key == "dataset_meta").first()
    return {
        "weights": weights_row.value_json if weights_row else DEFAULT_WEIGHTS,
        "solver_timeout_seconds": timeout_row.value_json if timeout_row else settings.SOLVER_TIMEOUT_SECONDS,
        "gemini_configured": settings.gemini_configured,
        "gemini_model": settings.GEMINI_MODEL,
        "dataset_meta": meta_row.value_json if meta_row else {"is_synthetic": True},
    }


@router.put("/settings")
def api_update_settings(payload: SettingsUpdate, db: DBSession = Depends(get_db)):
    if payload.weights is not None:
        row = db.query(SystemSetting).filter(SystemSetting.key == "solver_weights").first()
        if row:
            row.value_json = payload.weights.model_dump()
            row.updated_at = datetime.now(timezone.utc)
        else:
            db.add(SystemSetting(key="solver_weights", value_json=payload.weights.model_dump()))
    if payload.solver_timeout_seconds is not None:
        row = db.query(SystemSetting).filter(SystemSetting.key == "solver_timeout_seconds").first()
        if row:
            row.value_json = payload.solver_timeout_seconds
            row.updated_at = datetime.now(timezone.utc)
        else:
            db.add(SystemSetting(key="solver_timeout_seconds", value_json=payload.solver_timeout_seconds))
    record_audit(db, "UPDATE_SETTINGS", "settings", "Updated CAMPUSNEXUS solver preferences")
    db.commit()
    return api_get_settings(db)
