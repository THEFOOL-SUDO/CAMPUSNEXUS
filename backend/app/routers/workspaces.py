from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, require_roles
from app.database import get_db
from app.models import (
    Batch,
    Building,
    Course,
    Disruption,
    Faculty,
    Room,
    TimetableVersion,
)
from app.seed import seed_database

router = APIRouter(prefix="/api/workspaces", tags=["Workspaces & Isolation"])


def _workspace_summary(db: DBSession, ws: str) -> dict:
    active_v = (
        db.query(TimetableVersion)
        .filter(TimetableVersion.workspace == ws, TimetableVersion.is_active == True)  # noqa: E712
        .order_by(TimetableVersion.version_number.desc())
        .first()
    )
    return {
        "workspace": ws,
        "label": "Demo Workspace (Synthetic Data)" if ws == "demo" else "Real Institution Workspace (RMKCET)",
        "is_synthetic": ws == "demo",
        "buildings": db.query(Building).filter(Building.workspace == ws).count(),
        "classrooms": db.query(Room).filter(Room.workspace == ws, Room.room_type != "laboratory").count(),
        "laboratories": db.query(Room).filter(Room.workspace == ws, Room.room_type == "laboratory").count(),
        "faculty": db.query(Faculty).filter(Faculty.workspace == ws).count(),
        "batches": db.query(Batch).filter(Batch.workspace == ws).count(),
        "courses": db.query(Course).filter(Course.workspace == ws).count(),
        "active_version": {
            "id": active_v.id,
            "version_number": active_v.version_number,
            "solver_status": active_v.solver_status,
        } if active_v else None,
    }


@router.get("")
def list_workspaces(db: DBSession = Depends(get_db)):
    return {
        "workspaces": [
            _workspace_summary(db, "demo"),
            _workspace_summary(db, "real"),
        ]
    }


@router.post("/demo/reset")
def reset_demo_workspace(
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin")),
    db: DBSession = Depends(get_db),
):
    """
    Reset ONLY Demo Workspace availability & open disruptions.
    Strictly preserves all Real Institution Workspace records.
    """
    for r in db.query(Room).filter(Room.workspace == "demo").all():
        r.is_available = True
        r.unavailable_reason = None
    for f in db.query(Faculty).filter(Faculty.workspace == "demo").all():
        f.is_active = True
    for d in (
        db.query(Disruption)
        .filter(Disruption.workspace == "demo", Disruption.status.in_(["open", "proposed", "failed"]))
        .all()
    ):
        d.status = "reverted"

    # Re-ensure demo seed records exist if empty
    if db.query(Room).filter(Room.workspace == "demo").count() == 0:
        seed_database(db, force=False)

    record_audit(
        db,
        action="DEMO_WORKSPACE_RESET",
        entity_type="workspace",
        summary="Reset Demo Workspace availability & disruptions (Real Institution Workspace untouched)",
        details={"workspace": "demo"},
    )
    db.commit()
    return {
        "reset": True,
        "workspace": "demo",
        "real_workspace_untouched": True,
        "summary": _workspace_summary(db, "demo"),
    }
