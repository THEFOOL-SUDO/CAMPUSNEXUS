from typing import Optional
from fastapi import Header, HTTPException, Query

VALID_WORKSPACES = {"demo", "real"}


def get_workspace(
    workspace: Optional[str] = Query(default=None),
    x_workspace: Optional[str] = Header(default=None),
) -> str:
    """Resolve and validate the active workspace ('demo' or 'real'). Defaults to 'demo'."""
    ws = (workspace or x_workspace or "demo").strip().lower()
    if ws not in VALID_WORKSPACES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid workspace '{ws}'. Must be 'demo' or 'real'.",
        )
    return ws
