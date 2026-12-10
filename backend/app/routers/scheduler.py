from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, require_roles
from app.database import get_db
from app.models import Disruption, TimetableVersion
from app.schemas import (
    ApproveVersionRequest,
    DemoScenarioRequest,
    DisruptionCreate,
    GenerateRequest,
    RescheduleRequest,
    RollbackRequest,
    ValidateRequest,
)
from app.services.timetable_service import (
    approve_version,
    compute_resilience_score,
    create_disruption_record,
    execute_emergency_reschedule,
    generate_timetable,
    get_active_version,
    rollback_version,
    serialize_disruption,
    serialize_version,
    trigger_demo_scenario,
    validate_version,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api", tags=["Scheduler & Rescheduling"])


@router.post("/scheduler/generate")
def api_generate_timetable(
    req: GenerateRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    return generate_timetable(db, req, actor=actor.full_name, workspace=workspace)


@router.get("/scheduler/current")
def api_current_timetable(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    active = get_active_version(db, workspace=workspace)
    if not active:
        return {"active": False, "version": None}
    return {"active": True, "version": serialize_version(db, active, include_allocations=True)}


@router.get("/scheduler/versions")
def api_list_versions(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    versions = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == workspace)
        .order_by(TimetableVersion.version_number.desc())
        .all()
    )
    return [serialize_version(db, v, include_allocations=False) for v in versions]


@router.get("/scheduler/versions/{version_id}")
def api_get_version(
    version_id: int,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    v = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.id == version_id, TimetableVersion.workspace == workspace)
        .first()
    )
    if not v:
        raise HTTPException(status_code=404, detail="Timetable version not found in active workspace.")
    return serialize_version(db, v, include_allocations=True)


@router.get("/scheduler/conflicts")
def api_check_conflicts(
    version_id: int | None = None,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return validate_version(db, version_id=version_id, workspace=workspace)


@router.post("/scheduler/validate")
def api_validate(
    req: ValidateRequest,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return validate_version(db, version_id=req.version_id, workspace=workspace)


@router.post("/scheduler/reschedule")
def api_reschedule(
    req: RescheduleRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    try:
        return execute_emergency_reschedule(db, req, actor=actor.full_name, workspace=workspace)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/scheduler/approve")
def api_approve_version(
    req: ApproveVersionRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod")),
    db: DBSession = Depends(get_db),
):
    try:
        return approve_version(
            db, version_id=req.version_id, disruption_id=req.disruption_id, actor=actor.full_name, workspace=workspace
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/scheduler/rollback")
def api_rollback_version(
    req: RollbackRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin")),
    db: DBSession = Depends(get_db),
):
    try:
        return rollback_version(
            db, target_version_id=req.target_version_id, reason=req.reason, actor=actor.full_name, workspace=workspace
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/scheduler/resilience-score")
def api_resilience_score(
    candidate_version_id: int | None = None,
    w_realloc: float = Query(default=0.45, ge=0.0, le=1.0),
    w_continuity: float = Query(default=0.35, ge=0.0, le=1.0),
    w_unresolved: float = Query(default=0.20, ge=0.0, le=1.0),
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return compute_resilience_score(
        db,
        workspace=workspace,
        candidate_version_id=candidate_version_id,
        w_realloc=w_realloc,
        w_continuity=w_continuity,
        w_unresolved=w_unresolved,
    )


@router.post("/scheduler/demo-scenario")
def api_demo_scenario(req: DemoScenarioRequest, db: DBSession = Depends(get_db)):
    try:
        return trigger_demo_scenario(db, scenario=req.scenario)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/disruptions")
def api_list_disruptions(workspace: str = Depends(get_workspace), db: DBSession = Depends(get_db)):
    rows = (
        db.query(Disruption)
        .filter(Disruption.workspace == workspace)
        .order_by(Disruption.id.desc())
        .all()
    )
    return [serialize_disruption(db, d) for d in rows]


@router.post("/disruptions", status_code=201)
def api_create_disruption(
    req: DisruptionCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "maintenance_admin", "faculty")),
    db: DBSession = Depends(get_db),
):
    try:
        return create_disruption_record(db, req, actor=actor.full_name, workspace=workspace)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/disruptions/{disruption_id}")
def api_dismiss_disruption(
    disruption_id: int,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "maintenance_admin")),
    db: DBSession = Depends(get_db),
):
    d = db.query(Disruption).filter(Disruption.id == disruption_id, Disruption.workspace == workspace).first()
    if not d:
        raise HTTPException(status_code=404, detail="Disruption not found in active workspace.")
    d.status = "reverted"
    record_audit(
        db,
        "DISMISS_DISRUPTION",
        "disruption",
        f"Dismissed disruption {d.title}",
        entity_id=d.id,
        workspace=workspace,
    )
    db.commit()
    return {"dismissed": True, "id": disruption_id}
