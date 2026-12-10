import os
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.models import (
    DailySyncRun,
    EmailDelivery,
    FacultyLeave,
    Notification,
    NotificationPreference,
    Room,
    SubstituteAllocation,
    UserAccount,
)
from app.services.calendar_service import get_effective_schedule_for_date
from app.services.substitute_service import generate_substitute_proposals_for_leave
from app.services.timetable_service import get_active_version

IST_TZ = ZoneInfo("Asia/Kolkata")


def today_ist_str() -> str:
    return datetime.now(IST_TZ).strftime("%Y-%m-%d")


def _send_smtp_or_simulate(recipient_email: str, subject: str, body: str) -> tuple[str, str, Optional[str]]:
    smtp_host = os.environ.get("SMTP_HOST", "").strip()
    smtp_port = int(os.environ.get("SMTP_PORT", "587"))
    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_pass = os.environ.get("SMTP_PASS", "").strip()
    smtp_from = os.environ.get("SMTP_FROM", smtp_user or "noreply@campusnexus.local").strip()

    if not smtp_host:
        return "simulated", "simulated", None

    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = smtp_from
        msg["To"] = recipient_email
        msg.set_content(body)
        with smtplib.SMTP(smtp_host, smtp_port, timeout=5) as server:
            server.starttls()
            if smtp_user and smtp_pass:
                server.login(smtp_user, smtp_pass)
            server.send_message(msg)
        return "smtp", "sent", None
    except Exception as exc:
        return "smtp", "failed", f"{type(exc).__name__}: {exc}"


def dispatch_notification_and_email(
    db: DBSession,
    workspace: str,
    title: str,
    message: str,
    category: str,
    target_role: Optional[str] = None,
    target_department: Optional[str] = None,
    target_user_id: Optional[int] = None,
    target_batch_id: Optional[int] = None,
    priority: str = "normal",
    dedupe_key: Optional[str] = None,
    deep_link: Optional[str] = None,
) -> Dict[str, Any]:
    if dedupe_key:
        exists = db.query(Notification).filter(Notification.workspace == workspace, Notification.dedupe_key == dedupe_key).first()
        if exists:
            return {"deduplicated": True, "notification_id": exists.id}

    notif = Notification(
        workspace=workspace,
        target_role=target_role,
        target_department=target_department,
        target_user_id=target_user_id,
        target_batch_id=target_batch_id,
        priority=priority,
        dedupe_key=dedupe_key,
        title=title[:160],
        message=message[:500],
        category=category,
        deep_link=deep_link,
    )
    db.add(notif)

    # Dispatch email deliveries to matching active accounts respecting preferences
    uq = db.query(UserAccount).filter(UserAccount.is_active == True)  # noqa: E712
    if workspace == "real":
        uq = uq.filter(UserAccount.is_demo == False)  # noqa: E712
    else:
        uq = uq.filter(UserAccount.is_demo == True)  # noqa: E712
    if target_user_id:
        uq = uq.filter(UserAccount.id == target_user_id)
    elif target_role:
        uq = uq.filter(UserAccount.role == target_role)
    if target_department:
        uq = uq.filter((UserAccount.department == target_department) | (UserAccount.department.is_(None)))
    if target_batch_id:
        uq = uq.filter((UserAccount.batch_id == target_batch_id) | (UserAccount.batch_id.is_(None)))

    emails_sent = 0
    for user in uq.limit(20).all():
        pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
        if pref and not pref.email_enabled:
            continue
        mode, status, err = _send_smtp_or_simulate(user.email, title, message)
        db.add(
            EmailDelivery(
                workspace=workspace,
                recipient_email=user.email,
                recipient_role=user.role,
                subject=title[:200],
                body_preview=message[:500],
                category=category,
                delivery_mode=mode,
                status=status,
                attempts=1,
                last_error=err,
                sent_at=datetime.now(timezone.utc) if status in ("sent", "simulated") else None,
            )
        )
        emails_sent += 1

    db.flush()
    return {"deduplicated": False, "notification_id": notif.id, "emails_queued": emails_sent}


def run_daily_0600_sync(
    db: DBSession,
    sync_date: Optional[str] = None,
    workspace: str = "demo",
    triggered_by: str = "celery_beat_0600_ist",
    force: bool = False,
) -> Dict[str, Any]:
    target_date = sync_date or today_ist_str()
    idem_key = f"{workspace}:{target_date}"

    existing = db.query(DailySyncRun).filter(DailySyncRun.idempotency_key == idem_key).first()
    if existing and not force:
        return serialize_sync_run(existing, idempotent_hit=True)

    active = get_active_version(db, workspace=workspace)
    if not active:
        run = existing or DailySyncRun(
            workspace=workspace,
            sync_date=target_date,
            timezone_name="Asia/Kolkata",
            idempotency_key=idem_key,
        )
        run.status = "issue_flagged"
        run.affected_sessions_count = 0
        run.proposals_created = 0
        run.notifications_sent = 0
        run.summary = f"No active timetable published in {workspace} workspace for {target_date}."
        run.triggered_by = triggered_by
        run.ran_at = datetime.now(timezone.utc)
        if not existing:
            db.add(run)
        db.commit()
        return serialize_sync_run(run)

    eff = get_effective_schedule_for_date(db, date_str=target_date, workspace=workspace)
    approved_leaves = (
        db.query(FacultyLeave)
        .filter(
            FacultyLeave.workspace == workspace,
            FacultyLeave.status == "approved",
            FacultyLeave.start_date <= target_date,
            FacultyLeave.end_date >= target_date,
        )
        .all()
    )
    offline_rooms = db.query(Room).filter(Room.workspace == workspace, Room.is_available == False).all()  # noqa: E712

    proposals_created = 0
    affected_sessions = len(eff.get("suspended_sessions", []))
    unresolved_issues: List[str] = []

    for lv in approved_leaves:
        # Check if proposals already exist for this leave on target_date
        existing_subs = (
            db.query(SubstituteAllocation)
            .filter(SubstituteAllocation.leave_id == lv.id, SubstituteAllocation.date == target_date)
            .all()
        )
        if not existing_subs:
            new_subs = generate_substitute_proposals_for_leave(db, lv, workspace=workspace)
            proposals_created += len(new_subs)
            existing_subs = new_subs
        affected_sessions += len(existing_subs)
        unmatched = [s for s in existing_subs if not s.validation_passed]
        if unmatched:
            unresolved_issues.append(f"{len(unmatched)} leave session(s) on {target_date} lack qualified free substitutes.")

    if offline_rooms:
        unresolved_issues.append(f"{len(offline_rooms)} room(s) marked offline/unavailable.")

    notifs_sent = 0
    if proposals_created > 0:
        res = dispatch_notification_and_email(
            db,
            workspace=workspace,
            title=f"06:00 IST Daily Sync: {proposals_created} Substitute Proposal(s) Ready",
            message=f"Morning synchronization for {target_date} generated {proposals_created} syllabus-aware substitute proposal(s) awaiting HOD review.",
            category="daily_sync",
            target_role="hod",
            dedupe_key=f"sync:{workspace}:{target_date}:proposals" if not force else None,
            deep_link="/leaves",
        )
        if not res.get("deduplicated"):
            notifs_sent += 1

    if unresolved_issues:
        status = "issue_flagged"
        summary = " | ".join(unresolved_issues)
        dispatch_notification_and_email(
            db,
            workspace=workspace,
            title=f"06:00 IST Sync Alert ({target_date})",
            message=summary,
            category="daily_sync_alert",
            target_role="campus_admin",
            priority="emergency",
            dedupe_key=f"sync:{workspace}:{target_date}:alert" if not force else None,
            deep_link="/rescheduling",
        )
        notifs_sent += 1
    elif proposals_created > 0:
        status = "proposed"
        summary = f"Synchronized {target_date}: {proposals_created} substitute proposal(s) prepared; active timetable preserved safely."
    else:
        status = "no_changes"
        summary = f"06:00 IST Sync ({target_date}): {eff['status_banner']} — {len(eff.get('scheduled_sessions', []))} classes active, 0 unresolved conflicts."

    run = existing or DailySyncRun(
        workspace=workspace,
        sync_date=target_date,
        timezone_name="Asia/Kolkata",
        idempotency_key=idem_key,
    )
    run.status = status
    run.affected_sessions_count = affected_sessions
    run.proposals_created = proposals_created
    run.notifications_sent = notifs_sent
    run.summary = summary
    run.details_json = {
        "effective_banner": eff.get("status_banner"),
        "scheduled_count": len(eff.get("scheduled_sessions", [])),
        "suspended_count": len(eff.get("suspended_sessions", [])),
        "approved_leaves_today": len(approved_leaves),
        "offline_rooms_count": len(offline_rooms),
        "unresolved_issues": unresolved_issues,
    }
    run.triggered_by = triggered_by
    run.ran_at = datetime.now(timezone.utc)
    if not existing:
        db.add(run)

    record_audit(
        db,
        action="DAILY_0600_SYNC",
        entity_type="daily_sync_run",
        actor=triggered_by,
        summary=summary[:250],
        workspace=workspace,
    )
    db.commit()
    db.refresh(run)
    return serialize_sync_run(run)


def serialize_sync_run(run: DailySyncRun, idempotent_hit: bool = False) -> Dict[str, Any]:
    return {
        "id": run.id,
        "workspace": run.workspace,
        "sync_date": run.sync_date,
        "timezone": run.timezone_name,
        "status": run.status,
        "affected_sessions_count": run.affected_sessions_count,
        "proposals_created": run.proposals_created,
        "notifications_sent": run.notifications_sent,
        "summary": run.summary,
        "details": run.details_json or {},
        "triggered_by": run.triggered_by,
        "idempotent_hit": idempotent_hit,
        "ran_at": run.ran_at.isoformat() if run.ran_at else None,
    }
