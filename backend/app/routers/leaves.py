from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, get_current_actor, require_roles, role_tier
from app.database import get_db
from app.models import FacultyLeave, PERIODS, SubstituteAllocation
from app.services.substitute_service import (
    decide_substitute_allocation,
    generate_substitute_proposals_for_leave,
    review_leave_request,
    serialize_leave,
    serialize_substitute,
    submit_leave_request,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api", tags=["Leave & Substitute Allocation"])


class LeaveSubmitRequest(BaseModel):
    faculty_id: Optional[int] = None
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_full_day: bool = True
    affected_periods: List[int] = Field(default_factory=lambda: list(PERIODS))
    reason: str = Field(..., min_length=3, max_length=500)
    attachment_name: Optional[str] = None
    is_emergency: bool = False


class LeaveReviewRequest(BaseModel):
    approve: bool
    review_notes: str = Field(default="", max_length=255)


class SubstituteDecideRequest(BaseModel):
    action: str = Field(..., pattern="^(approve|reject)$")
    chosen_faculty_id: Optional[int] = None


@router.get("/leaves")
def api_list_leaves(
    status: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    tier = role_tier(actor.role)
    if tier == "STUDENT":
        raise HTTPException(status_code=403, detail="Students cannot access staff leave records.")
    q = db.query(FacultyLeave).filter(FacultyLeave.workspace == workspace)
    if tier == "HOD" and actor.department:
        q = q.filter(FacultyLeave.department == actor.department)
    elif tier == "STAFF":
        if not actor.faculty_id:
            return []
        q = q.filter(FacultyLeave.faculty_id == actor.faculty_id)
    if status and status != "ALL":
        q = q.filter(FacultyLeave.status == status)
    rows = q.order_by(FacultyLeave.created_at.desc(), FacultyLeave.id.desc()).all()
    return [serialize_leave(db, r) for r in rows]


@router.post("/leaves")
def api_submit_leave(
    req: LeaveSubmitRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod", "faculty", "staff")),
    db: DBSession = Depends(get_db),
):
    try:
        return submit_leave_request(db, req.model_dump(), actor=actor, workspace=workspace)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/leaves/{leave_id}/review")
def api_review_leave(
    leave_id: int,
    req: LeaveReviewRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    try:
        return review_leave_request(
            db,
            leave_id=leave_id,
            approve=req.approve,
            review_notes=req.review_notes,
            actor=actor,
            workspace=workspace,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/substitutes")
def api_list_substitutes(
    leave_id: Optional[int] = None,
    status: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    tier = role_tier(actor.role)
    if tier == "STUDENT":
        raise HTTPException(status_code=403, detail="Students cannot view substitute candidate rankings.")
    q = db.query(SubstituteAllocation).filter(SubstituteAllocation.workspace == workspace)
    if leave_id:
        q = q.filter(SubstituteAllocation.leave_id == leave_id)
    if status and status != "ALL":
        q = q.filter(SubstituteAllocation.status == status)
    if tier == "STAFF" and actor.faculty_id:
        q = q.filter(
            (SubstituteAllocation.original_faculty_id == actor.faculty_id)
            | (SubstituteAllocation.substitute_faculty_id == actor.faculty_id)
        )
    rows = q.order_by(SubstituteAllocation.urgency_score.desc(), SubstituteAllocation.id.desc()).all()
    return [serialize_substitute(db, s) for s in rows]


@router.post("/substitutes/generate/{leave_id}")
def api_generate_substitutes(
    leave_id: int,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    lv = db.query(FacultyLeave).filter(FacultyLeave.id == leave_id, FacultyLeave.workspace == workspace).first()
    if not lv:
        raise HTTPException(status_code=404, detail="Leave not found.")
    subs = generate_substitute_proposals_for_leave(db, lv, workspace=workspace)
    db.commit()
    return [serialize_substitute(db, s) for s in subs]


@router.post("/substitutes/{sub_id}/decide")
def api_decide_substitute(
    sub_id: int,
    req: SubstituteDecideRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    try:
        return decide_substitute_allocation(
            db,
            sub_id=sub_id,
            action=req.action,
            chosen_faculty_id=req.chosen_faculty_id,
            actor=actor,
            workspace=workspace,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
