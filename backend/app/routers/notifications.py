from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, get_current_actor, role_tier
from app.database import get_db
from app.models import Notification
from app.workspace import get_workspace

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


def _role_matches(target_role: str | None, actor: ActorPrincipal) -> bool:
    if not target_role:
        return True
    tier = role_tier(actor.role)
    if tier == "ADMIN":
        return True
    t = target_role.strip().lower()
    if t in ("staff", "faculty") and tier == "STAFF":
        return True
    if t == "hod" and tier == "HOD":
        return True
    if t == "student" and tier == "STUDENT":
        return True
    return actor.role == t


@router.get("")
def list_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    rows = (
        db.query(Notification)
        .filter(Notification.workspace == workspace)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(limit)
        .all()
    )
    # Scope targeted notifications cleanly (null targets broadcast to matching workspace audience)
    tier = role_tier(actor.role)
    visible = []
    for n in rows:
        if n.target_user_id and actor.user_id and n.target_user_id != actor.user_id and tier != "ADMIN":
            continue
        if n.target_user_id and not actor.user_id and tier != "ADMIN":
            continue
        if n.target_batch_id and actor.batch_id and n.target_batch_id != actor.batch_id and tier == "STUDENT":
            continue
        if not _role_matches(n.target_role, actor):
            continue
        if n.target_department and actor.department and actor.department != n.target_department and tier != "ADMIN":
            continue
        if unread_only and n.is_read:
            continue
        visible.append({
            "id": n.id,
            "workspace": n.workspace,
            "target_role": n.target_role,
            "target_department": n.target_department,
            "target_user_id": n.target_user_id,
            "target_batch_id": n.target_batch_id,
            "title": n.title,
            "message": n.message,
            "category": n.category,
            "deep_link": n.deep_link,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat() if n.created_at else None,
        })
    return {
        "workspace": workspace,
        "unread_count": sum(1 for item in visible if not item["is_read"]),
        "notifications": visible,
    }


@router.post("/{notif_id}/read")
def mark_notification_read(
    notif_id: int,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.workspace == workspace).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found in active workspace.")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}


@router.post("/read-all")
def mark_all_read(
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
):
    updated = (
        db.query(Notification)
        .filter(Notification.workspace == workspace, Notification.is_read == False)  # noqa: E712
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return {"marked_read": updated}
