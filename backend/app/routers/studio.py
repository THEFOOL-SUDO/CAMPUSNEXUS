from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, require_roles
from app.database import get_db
from app.services.studio_service import (
    create_draft,
    evaluate_move,
    list_drafts,
    publish_draft,
    repair_draft_with_cpsat,
    update_draft,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api/studio", tags=["Visual Timetable Studio"])


class DraftCreateRequest(BaseModel):
    base_version_id: Optional[int] = None
    name: str = Field(default="Studio Working Draft", min_length=2, max_length=160)


class DraftUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    allocations: List[Dict[str, Any]]
    undo_stack_summary: Optional[List[str]] = None


class EvaluateMoveRequest(BaseModel):
    allocations: List[Dict[str, Any]]
    session_id: int
    target_room_id: int
    target_day: int
    target_period: int


class RepairDraftRequest(BaseModel):
    allocations: List[Dict[str, Any]]
    focus_session_id: Optional[int] = None


@router.get("/drafts")
def api_list_drafts(
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    return list_drafts(db, workspace=workspace)


@router.post("/drafts")
def api_create_draft(
    req: DraftCreateRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "department_coordinator")),
    db: DBSession = Depends(get_db),
):
    try:
        return create_draft(db, req.base_version_id, req.name, actor=actor, workspace=workspace)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/drafts/{draft_uuid}")
def api_update_draft(
    draft_uuid: str,
    req: DraftUpdateRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "department_coordinator")),
    db: DBSession = Depends(get_db),
):
    try:
        return update_draft(
            db,
            draft_uuid=draft_uuid,
            allocations=req.allocations,
            undo_summary=req.undo_stack_summary,
            name=req.name,
            actor=actor,
            workspace=workspace,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/evaluate-move")
def api_evaluate_move(
    req: EvaluateMoveRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "department_coordinator")),
    db: DBSession = Depends(get_db),
):
    try:
        return evaluate_move(
            db,
            allocations=req.allocations,
            session_id=req.session_id,
            target_room_id=req.target_room_id,
            target_day=req.target_day,
            target_period=req.target_period,
            workspace=workspace,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/repair-draft")
def api_repair_draft(
    req: RepairDraftRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "hod", "department_coordinator")),
    db: DBSession = Depends(get_db),
):
    return repair_draft_with_cpsat(
        db,
        allocations=req.allocations,
        focus_session_id=req.focus_session_id,
        workspace=workspace,
    )


@router.post("/drafts/{draft_uuid}/publish")
def api_publish_draft(
    draft_uuid: str,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin")),
    db: DBSession = Depends(get_db),
):
    try:
        return publish_draft(db, draft_uuid=draft_uuid, actor=actor, workspace=workspace)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
