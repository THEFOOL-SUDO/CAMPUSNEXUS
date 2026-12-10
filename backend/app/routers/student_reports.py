import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import ActorPrincipal, get_current_actor, require_roles, role_tier
from app.database import get_db
from app.models import (
    Batch,
    Course,
    Notification,
    ReportIdentityAccessLog,
    StudentReport,
    UserAccount,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api/student-reports", tags=["Student Reporting & Protected Identity"])

ALLOWED_CATEGORIES = {
    "faculty_absent",
    "class_not_conducted",
    "timetable_mismatch",
    "room_unavailable",
    "schedule_issue",
    "other",
}
ALLOWED_STATUSES = {"submitted", "under_review", "action_required", "resolved", "rejected"}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class StudentReportCreate(BaseModel):
    category: str = Field(..., min_length=3, max_length=48)
    incident_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    period: Optional[int] = Field(default=None, ge=1, le=8)
    course_id: Optional[int] = None
    batch_id: Optional[int] = None
    department: Optional[str] = None
    description: str = Field(..., min_length=5, max_length=2000)
    evidence_note: Optional[str] = Field(default=None, max_length=255)


class ReportReviewRequest(BaseModel):
    status: str
    hod_internal_notes: Optional[str] = None
    rejection_reason: Optional[str] = None


def _serialize_report_for_role(
    db: DBSession,
    rep: StudentReport,
    actor: ActorPrincipal,
    include_identity: bool = False,
) -> Dict[str, Any]:
    tier = role_tier(actor.role)
    course = db.query(Course).filter(Course.id == rep.course_id).first() if rep.course_id else None
    batch = db.query(Batch).filter(Batch.id == rep.batch_id).first() if rep.batch_id else None
    can_see_notes = tier in ("ADMIN", "HOD")

    base: Dict[str, Any] = {
        "id": rep.id,
        "report_code": rep.report_code,
        "workspace": rep.workspace,
        "department": rep.department,
        "batch_id": rep.batch_id,
        "batch_code": batch.batch_code if batch else None,
        "course_id": rep.course_id,
        "course_code": course.course_code if course else None,
        "course_name": course.name if course else None,
        "category": rep.category,
        "incident_date": rep.incident_date,
        "period": rep.period,
        "description": rep.description,
        "evidence_note": rep.evidence_note,
        "status": rep.status,
        "rejection_reason": rep.rejection_reason,
        "reviewed_by": rep.reviewed_by,
        "created_at": rep.created_at.isoformat() if rep.created_at else None,
        "updated_at": rep.updated_at.isoformat() if rep.updated_at else None,
        "reporter_display": "Anonymous Student" if tier == "STAFF" else (
            rep.student_name_snapshot if (include_identity and tier in ("ADMIN", "HOD")) else (
                "You (Anonymous to Staff)" if rep.student_user_id == actor.user_id else "Protected Identity (Audit-Logged Reveal)"
            )
        ),
        "identity_protected": True,
    }
    if can_see_notes:
        base["hod_internal_notes"] = rep.hod_internal_notes
    if include_identity and tier in ("ADMIN", "HOD"):
        base["student_name"] = rep.student_name_snapshot
        base["student_roll"] = rep.student_roll_snapshot
        base["identity_protected"] = False
    return base


@router.get("")
def list_student_reports(
    status: Optional[str] = None,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod", "faculty", "staff", "student")),
    db: DBSession = Depends(get_db),
):
    tier = role_tier(actor.role)
    q = db.query(StudentReport).filter(StudentReport.workspace == workspace)
    if tier == "STUDENT":
        if not actor.user_id:
            return []
        q = q.filter(StudentReport.student_user_id == actor.user_id)
    elif tier == "HOD":
        if actor.department:
            q = q.filter(StudentReport.department == actor.department)
    elif tier == "STAFF":
        if actor.department:
            q = q.filter(StudentReport.department == actor.department)

    if status and status != "ALL":
        q = q.filter(StudentReport.status == status)
    rows = q.order_by(StudentReport.created_at.desc(), StudentReport.id.desc()).all()
    # Identity is NEVER returned directly in list endpoint for Staff/Students (and HOD uses explicit audited reveal endpoint!)
    return [_serialize_report_for_role(db, r, actor=actor, include_identity=False) for r in rows]


@router.post("")
def submit_student_report(
    req: StudentReportCreate,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "student")),
    db: DBSession = Depends(get_db),
):
    if req.category not in ALLOWED_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category. Allowed: {', '.join(sorted(ALLOWED_CATEGORIES))}")

    user_row = db.query(UserAccount).filter(UserAccount.username == actor.username).first()
    uid = actor.user_id or (user_row.id if user_row else None)
    if not uid:
        raise HTTPException(status_code=400, detail="Authenticated user account required to submit report.")

    batch_id = req.batch_id or actor.batch_id
    dept = req.department or actor.department or "CSE"
    if batch_id:
        b = db.query(Batch).filter(Batch.id == batch_id).first()
        if b:
            dept = b.department

    rep = StudentReport(
        report_code=f"REP-{uuid.uuid4().hex[:6].upper()}",
        workspace=workspace,
        department=dept,
        batch_id=batch_id,
        course_id=req.course_id,
        student_user_id=uid,
        student_name_snapshot=actor.full_name,
        student_roll_snapshot=actor.roll_number or actor.username,
        category=req.category,
        incident_date=req.incident_date,
        period=req.period,
        description=req.description.strip(),
        evidence_note=req.evidence_note,
        status="submitted",
    )
    db.add(rep)
    db.flush()

    record_audit(
        db,
        action="STUDENT_REPORT_SUBMITTED",
        entity_type="student_report",
        entity_id=rep.id,
        actor="anonymous_student_portal",  # Do not leak identity into general audit logs!
        summary=f"Submitted {rep.report_code} ({rep.category}) for {rep.department} on {rep.incident_date}",
        workspace=workspace,
    )
    # Notify HOD without student name in preview!
    db.add(
        Notification(
            workspace=workspace,
            target_role="hod",
            target_department=dept,
            priority="normal",
            dedupe_key=f"report_new:{rep.id}",
            title=f"New Student Report {rep.report_code} ({rep.category.replace('_', ' ').title()})",
            message=f"{dept} report filed for {rep.incident_date}" + (f" P{rep.period}" if rep.period else "") + ". Open Reports to investigate.",
            category="student_report",
            deep_link="/reports-center",
        )
    )
    db.commit()
    db.refresh(rep)
    return _serialize_report_for_role(db, rep, actor=actor, include_identity=False)


@router.get("/{report_id}/identity")
def reveal_report_identity(
    report_id: int,
    reason: str = "HOD investigation",
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    rep = db.query(StudentReport).filter(StudentReport.id == report_id, StudentReport.workspace == workspace).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found.")
    if role_tier(actor.role) == "HOD" and actor.department and rep.department != actor.department:
        raise HTTPException(status_code=403, detail="HOD cannot access report identities outside their assigned department.")

    log = ReportIdentityAccessLog(
        report_id=rep.id,
        workspace=workspace,
        accessor_username=actor.username,
        accessor_role=actor.role,
        accessor_department=actor.department,
        reason=reason.strip() or "HOD investigation",
    )
    db.add(log)
    record_audit(
        db,
        action="REPORT_IDENTITY_REVEALED",
        entity_type="student_report",
        entity_id=rep.id,
        actor=actor.username,
        summary=f"{actor.role} ({actor.username}) accessed protected student identity for {rep.report_code}",
        workspace=workspace,
    )
    db.commit()

    access_logs = (
        db.query(ReportIdentityAccessLog)
        .filter(ReportIdentityAccessLog.report_id == rep.id)
        .order_by(ReportIdentityAccessLog.accessed_at.desc())
        .all()
    )
    return {
        "report": _serialize_report_for_role(db, rep, actor=actor, include_identity=True),
        "access_history": [
            {
                "id": l.id,
                "accessor_username": l.accessor_username,
                "accessor_role": l.accessor_role,
                "reason": l.reason,
                "accessed_at": l.accessed_at.isoformat() if l.accessed_at else None,
            }
            for l in access_logs
        ],
    }


@router.put("/{report_id}/review")
def review_student_report(
    report_id: int,
    req: ReportReviewRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    if req.status not in ALLOWED_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {', '.join(sorted(ALLOWED_STATUSES))}")
    rep = db.query(StudentReport).filter(StudentReport.id == report_id, StudentReport.workspace == workspace).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found.")
    if role_tier(actor.role) == "HOD" and actor.department and rep.department != actor.department:
        raise HTTPException(status_code=403, detail="HOD cannot review reports from another department.")

    rep.status = req.status
    if req.hod_internal_notes is not None:
        rep.hod_internal_notes = req.hod_internal_notes
    if req.rejection_reason is not None:
        rep.rejection_reason = req.rejection_reason
    rep.reviewed_by = actor.full_name
    rep.updated_at = utcnow()

    record_audit(
        db,
        action="STUDENT_REPORT_REVIEWED",
        entity_type="student_report",
        entity_id=rep.id,
        actor=actor.username,
        summary=f"Updated {rep.report_code} status -> {rep.status}",
        workspace=workspace,
    )
    db.add(
        Notification(
            workspace=workspace,
            target_role="student",
            target_user_id=rep.student_user_id,
            target_batch_id=rep.batch_id,
            priority="normal",
            dedupe_key=f"report_status:{rep.id}:{rep.status}",
            title=f"Report {rep.report_code} Status: {rep.status.replace('_', ' ').title()}",
            message=f"Reviewed by {actor.full_name}." + (f" Note: {rep.rejection_reason}" if rep.status == "rejected" and rep.rejection_reason else ""),
            category="report_status",
            deep_link="/reports-center",
        )
    )
    db.commit()
    db.refresh(rep)
    return _serialize_report_for_role(db, rep, actor=actor, include_identity=False)
