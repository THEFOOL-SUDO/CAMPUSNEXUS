from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession

from app.auth import ActorPrincipal, require_roles
from app.database import get_db
from app.models import ImportedDocument
from app.services.multimodal_import_service import (
    commit_imported_document,
    extract_and_stage_document,
    serialize_imported_doc,
)
from app.workspace import get_workspace

router = APIRouter(prefix="/api/multimodal-imports", tags=["Gemini Multimodal Academic Imports"])


class MultimodalCommitRequest(BaseModel):
    reviewed_records: List[Dict[str, Any]]
    publish_if_valid: bool = False
    meta_overrides: Optional[Dict[str, Any]] = None


@router.get("")
def list_imported_documents(
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    rows = (
        db.query(ImportedDocument)
        .filter(ImportedDocument.workspace == workspace)
        .order_by(ImportedDocument.created_at.desc())
        .limit(30)
        .all()
    )
    return [serialize_imported_doc(d) for d in rows]


@router.post("/extract")
async def api_extract_document(
    file: UploadFile = File(...),
    import_kind: str = Form(default="timetable"),
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    filename = file.filename or "document.xlsx"
    content = await file.read()
    try:
        return extract_and_stage_document(
            db,
            filename=filename,
            content=content,
            import_kind=import_kind,
            workspace=workspace,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{doc_uuid}/commit")
def api_commit_document(
    doc_uuid: str,
    req: MultimodalCommitRequest,
    workspace: str = Depends(get_workspace),
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin", "hod")),
    db: DBSession = Depends(get_db),
):
    try:
        return commit_imported_document(
            db,
            doc_uuid=doc_uuid,
            reviewed_records=req.reviewed_records,
            publish_if_valid=req.publish_if_valid,
            actor=actor,
            workspace=workspace,
            meta_overrides=req.meta_overrides,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
