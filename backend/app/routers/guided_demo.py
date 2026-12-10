from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, require_roles
from app.database import get_db
from app.models import DemoExecution
from app.services.guided_demo_service import run_18_step_guided_demo, serialize_demo_execution
from app.workspace import get_workspace

router = APIRouter(prefix="/api/demo", tags=["Admin Guided Demo"])


@router.get("/executions")
def api_list_demo_executions(
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    rows = (
        db.query(DemoExecution)
        .filter(DemoExecution.workspace == "demo")
        .order_by(DemoExecution.started_at.desc(), DemoExecution.id.desc())
        .limit(10)
        .all()
    )
    return [serialize_demo_execution(r) for r in rows]


@router.post("/run-guided")
def api_run_guided_demo(
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    if workspace != "demo":
        raise HTTPException(
            status_code=403,
            detail="Guided Demo can ONLY execute inside the isolated 'demo' workspace to protect Real Institution data.",
        )
    return run_18_step_guided_demo(db, actor)
