from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, get_current_actor, require_roles
from app.database import get_db
from app.models import DailySyncRun, EmailDelivery, NotificationPreference, UserAccount
from app.services.daily_sync_service import (
    _send_smtp_or_simulate,
    run_daily_0600_sync,
    serialize_sync_run,
    today_ist_str,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api", tags=["Daily 06:00 Sync & Email Notifications"])


class SyncTriggerRequest(BaseModel):
    sync_date: Optional[str] = None
    force: bool = False


class PreferenceUpdateRequest(BaseModel):
    in_app_enabled: bool = True
    email_enabled: bool = True
    emergency_immediate: bool = True


@router.get("/sync/status")
def api_sync_status(
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    runs = (
        db.query(DailySyncRun)
        .filter(DailySyncRun.workspace == workspace)
        .order_by(DailySyncRun.ran_at.desc(), DailySyncRun.id.desc())
        .limit(15)
        .all()
    )
    return {
        "timezone": "Asia/Kolkata",
        "scheduled_cron": "06:00 IST Daily (Celery Beat)",
        "today_ist": today_ist_str(),
        "latest_run": serialize_sync_run(runs[0]) if runs else None,
        "history": [serialize_sync_run(r) for r in runs],
    }


@router.post("/sync/run")
def api_trigger_sync(
    req: SyncTriggerRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    return run_daily_0600_sync(
        db,
        sync_date=req.sync_date,
        workspace=workspace,
        triggered_by=f"manual:{actor.username}",
        force=req.force,
    )


@router.get("/notifications/preferences")
def api_get_preferences(
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    user = db.query(UserAccount).filter(UserAccount.username == actor.username).first()
    if not user:
        return {"in_app_enabled": True, "email_enabled": True, "emergency_immediate": True}
    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    if not pref:
        return {"in_app_enabled": True, "email_enabled": True, "emergency_immediate": True}
    return {
        "in_app_enabled": pref.in_app_enabled,
        "email_enabled": pref.email_enabled,
        "emergency_immediate": pref.emergency_immediate,
    }


@router.put("/notifications/preferences")
def api_update_preferences(
    req: PreferenceUpdateRequest,
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    user = db.query(UserAccount).filter(UserAccount.username == actor.username).first()
    if not user:
        raise HTTPException(status_code=404, detail="User profile not found.")
    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    if not pref:
        pref = NotificationPreference(user_id=user.id)
        db.add(pref)
    pref.in_app_enabled = req.in_app_enabled
    pref.email_enabled = req.email_enabled
    pref.emergency_immediate = req.emergency_immediate
    db.commit()
    return {
        "in_app_enabled": pref.in_app_enabled,
        "email_enabled": pref.email_enabled,
        "emergency_immediate": pref.emergency_immediate,
    }


@router.get("/notifications/emails")
def api_list_emails(
    limit: int = Query(default=40, ge=1, le=100),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    rows = (
        db.query(EmailDelivery)
        .filter(EmailDelivery.workspace == workspace)
        .order_by(EmailDelivery.created_at.desc(), EmailDelivery.id.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": e.id,
            "recipient_email": e.recipient_email,
            "recipient_role": e.recipient_role,
            "subject": e.subject,
            "body_preview": e.body_preview,
            "category": e.category,
            "delivery_mode": e.delivery_mode,
            "status": e.status,
            "attempts": e.attempts,
            "last_error": e.last_error,
            "created_at": e.created_at.isoformat() if e.created_at else None,
            "sent_at": e.sent_at.isoformat() if e.sent_at else None,
        }
        for e in rows
    ]


@router.post("/notifications/emails/{email_id}/retry")
def api_retry_email(
    email_id: int,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    em = db.query(EmailDelivery).filter(EmailDelivery.id == email_id, EmailDelivery.workspace == workspace).first()
    if not em:
        raise HTTPException(status_code=404, detail="Email delivery log not found.")
    mode, status, err = _send_smtp_or_simulate(em.recipient_email, em.subject, em.body_preview)
    em.delivery_mode = mode
    em.status = status
    em.attempts += 1
    em.last_error = err
    em.sent_at = datetime.now() if status in ("sent", "simulated") else None
    db.commit()
    return {"id": em.id, "status": em.status, "attempts": em.attempts, "delivery_mode": em.delivery_mode}
