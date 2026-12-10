from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, get_current_actor, require_roles
from app.database import get_db
from app.models import Syllabus, SyllabusProgressLog
from app.services.syllabus_service import (
    create_syllabus_record,
    list_syllabi,
    serialize_syllabus,
    update_topic_progress,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api/syllabi", tags=["Syllabus Management & Progress"])


class SyllabusTopicCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    planned_hours: float = Field(default=2.0, ge=0.5, le=40.0)
    planned_completion_date: Optional[str] = None


class SyllabusUnitCreate(BaseModel):
    unit_number: int = Field(default=1, ge=1, le=12)
    title: str = Field(..., min_length=2, max_length=180)
    planned_hours: float = Field(default=8.0, ge=1.0, le=60.0)
    planned_completion_date: Optional[str] = None
    topics: List[SyllabusTopicCreate] = Field(default_factory=list)


class SyllabusCreate(BaseModel):
    course_id: int
    batch_id: Optional[int] = None
    faculty_id: Optional[int] = None
    academic_year_id: Optional[int] = None
    semester_id: Optional[int] = None
    year_of_study: int = Field(default=2, ge=1, le=4)
    title: Optional[str] = None
    semester_start_date: str = Field(default="2026-07-15")
    semester_end_date: str = Field(default="2026-12-18")
    total_planned_hours: float = Field(default=40.0, ge=1.0, le=200.0)
    units: List[SyllabusUnitCreate] = Field(default_factory=list)


class TopicProgressUpdate(BaseModel):
    is_completed: bool
    hours_spent: float = Field(default=2.0, ge=0.0, le=50.0)
    completed_date: Optional[str] = None
    remarks: Optional[str] = Field(default=None, max_length=255)


@router.get("")
def api_list_syllabi(
    department: Optional[str] = None,
    faculty_id: Optional[int] = None,
    batch_id: Optional[int] = None,
    course_id: Optional[int] = None,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    return list_syllabi(
        db,
        workspace=workspace,
        actor=actor,
        department=department,
        faculty_id=faculty_id,
        batch_id=batch_id,
        course_id=course_id,
    )


@router.post("")
def api_create_syllabus(
    req: SyllabusCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    try:
        return create_syllabus_record(db, req.model_dump(), actor=actor, workspace=workspace)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/topics/{topic_id}/progress")
def api_update_topic_progress(
    topic_id: int,
    req: TopicProgressUpdate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod", "faculty", "staff")),
    db: DBSession = Depends(get_db),
):
    try:
        return update_topic_progress(
            db,
            topic_id=topic_id,
            is_completed=req.is_completed,
            hours_spent=req.hours_spent,
            completed_date=req.completed_date,
            remarks=req.remarks,
            actor=actor,
            workspace=workspace,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/{syllabus_id}/logs")
def api_syllabus_logs(
    syllabus_id: int,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    syl = db.query(Syllabus).filter(Syllabus.id == syllabus_id, Syllabus.workspace == workspace).first()
    if not syl:
        raise HTTPException(status_code=404, detail="Syllabus not found.")
    logs = (
        db.query(SyllabusProgressLog)
        .filter(SyllabusProgressLog.syllabus_id == syllabus_id, SyllabusProgressLog.workspace == workspace)
        .order_by(SyllabusProgressLog.created_at.desc())
        .limit(50)
        .all()
    )
    return {
        "syllabus": serialize_syllabus(db, syl, include_units=False),
        "logs": [
            {
                "id": l.id,
                "topic_id": l.topic_id,
                "actor_name": l.actor_name,
                "previous_completed": l.previous_completed,
                "new_completed": l.new_completed,
                "hours_logged": l.hours_logged,
                "remarks": l.remarks,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
    }
