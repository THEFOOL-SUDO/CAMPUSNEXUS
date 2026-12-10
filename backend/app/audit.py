from typing import Any, Dict, Optional
from sqlalchemy.orm import Session as DBSession

from app.models import AuditLog


def record_audit(
    db: DBSession,
    action: str,
    entity_type: str,
    summary: str,
    entity_id: Optional[int] = None,
    actor: str = "Administrator",
    details: Optional[Dict[str, Any]] = None,
    workspace: str = "demo",
) -> AuditLog:
    entry = AuditLog(
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor=actor,
        summary=summary,
        details_json=details or {},
        workspace=workspace,
    )
    db.add(entry)
    db.flush()
    return entry
