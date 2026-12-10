from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.auth import (
    ALL_ROLES,
    ActorPrincipal,
    check_rate_limit,
    create_access_token,
    ensure_default_accounts,
    get_current_actor,
    get_role_capabilities,
    hash_password,
    require_roles,
    role_tier,
    verify_password,
)
from app.database import get_db
from app.models import NotificationPreference, UserAccount

router = APIRouter(prefix="/api", tags=["Authentication, RBAC & Users"])


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=3, max_length=128)


class DemoLoginRequest(BaseModel):
    role: str = Field(..., pattern="^(super_admin|campus_admin|admin|hod|department_coordinator|faculty|staff|student|maintenance_admin)$")


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=3, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class UserCreateRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=128)
    email: str = Field(..., min_length=5, max_length=128)
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(default="faculty")
    department: Optional[str] = None
    faculty_id: Optional[int] = None
    batch_id: Optional[int] = None
    roll_number: Optional[str] = None
    is_demo: bool = False


class UserUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    role: Optional[str] = None
    department: Optional[str] = None
    faculty_id: Optional[int] = None
    batch_id: Optional[int] = None
    roll_number: Optional[str] = None
    is_active: Optional[bool] = None


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6, max_length=128)


def _serialize_user_payload(u: UserAccount) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "full_name": u.full_name,
        "email": u.email,
        "role": u.role,
        "role_tier": role_tier(u.role),
        "department": u.department,
        "faculty_id": u.faculty_id,
        "batch_id": u.batch_id,
        "roll_number": u.roll_number,
        "is_active": u.is_active,
        "is_demo": u.is_demo,
        "created_at": u.created_at.isoformat() if u.created_at else None,
    }


@router.get("/auth/me")
def get_me(actor: ActorPrincipal = Depends(get_current_actor)):
    return {
        "user_id": actor.user_id,
        "username": actor.username,
        "full_name": actor.full_name,
        "role": actor.role,
        "role_tier": role_tier(actor.role),
        "department": actor.department,
        "faculty_id": actor.faculty_id,
        "batch_id": actor.batch_id,
        "roll_number": actor.roll_number,
        "is_demo": actor.is_demo,
        "authenticated": actor.authenticated,
        "capabilities": get_role_capabilities(actor.role),
    }


@router.get("/auth/demo-personas")
def list_demo_personas(db: DBSession = Depends(get_db)):
    ensure_default_accounts(db)
    db.commit()
    rows = db.query(UserAccount).filter(UserAccount.is_demo == True, UserAccount.is_active == True).all()  # noqa: E712
    return {
        "notice": "ADMIN/DEV DEMO PERSONAS ONLY — Cannot authenticate into Real Institution Workspace.",
        "personas": [_serialize_user_payload(u) for u in rows],
    }


@router.post("/auth/demo-login")
def demo_persona_login(
    req: DemoLoginRequest,
    request: Request,
    db: DBSession = Depends(get_db),
):
    check_rate_limit(request, bucket="auth", limit=60, window_seconds=60)
    ensure_default_accounts(db)
    target_role = {"admin": "campus_admin", "staff": "faculty"}.get(req.role, req.role)
    user = (
        db.query(UserAccount)
        .filter(UserAccount.role == target_role, UserAccount.is_demo == True, UserAccount.is_active == True)  # noqa: E712
        .first()
    )
    if not user:
        raise HTTPException(status_code=404, detail=f"Demo persona for role '{req.role}' not found.")
    token = create_access_token(user)
    record_audit(
        db,
        action="DEMO_PERSONA_SWITCH",
        entity_type="auth",
        actor=user.username,
        summary=f"Switched Demo session persona to {user.role} ({user.full_name})",
        workspace="demo",
    )
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "is_demo": True,
        "user": _serialize_user_payload(user),
    }


@router.post("/auth/login")
def real_login(
    req: LoginRequest,
    request: Request,
    db: DBSession = Depends(get_db),
):
    check_rate_limit(request, bucket="auth", limit=30, window_seconds=60)
    ensure_default_accounts(db)
    user = db.query(UserAccount).filter(UserAccount.username == req.username).first()
    if not user or not user.is_active or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    token = create_access_token(user)
    record_audit(
        db,
        action="USER_LOGIN",
        entity_type="auth",
        actor=user.username,
        summary=f"Authenticated {user.username} (role={user.role})",
        workspace="demo" if user.is_demo else "real",
    )
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "is_demo": user.is_demo,
        "user": _serialize_user_payload(user),
    }


@router.post("/auth/change-password")
def change_own_password(
    req: ChangePasswordRequest,
    actor: ActorPrincipal = Depends(get_current_actor),
    db: DBSession = Depends(get_db),
):
    if not actor.authenticated:
        raise HTTPException(status_code=401, detail="Must be signed in to change password.")
    user = db.query(UserAccount).filter(UserAccount.username == actor.username).first()
    if not user or not verify_password(req.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    user.password_hash = hash_password(req.new_password)
    user.must_reset_password = False
    record_audit(
        db,
        action="PASSWORD_CHANGED",
        entity_type="user_account",
        entity_id=user.id,
        actor=actor.username,
        summary=f"Updated password for {user.username}",
        workspace="demo" if user.is_demo else "real",
    )
    db.commit()
    return {"updated": True}


@router.get("/users")
def list_users(
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    ensure_default_accounts(db)
    db.commit()
    rows = db.query(UserAccount).order_by(UserAccount.is_demo.asc(), UserAccount.role.asc(), UserAccount.username.asc()).all()
    return [_serialize_user_payload(u) for u in rows]


@router.post("/users")
def create_user_account(
    req: UserCreateRequest,
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    if req.role not in ALL_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid role '{req.role}'. Allowed: {', '.join(ALL_ROLES)}")
    if db.query(UserAccount).filter(UserAccount.username == req.username.strip()).first():
        raise HTTPException(status_code=409, detail=f"Username '{req.username}' already exists.")
    u = UserAccount(
        username=req.username.strip(),
        full_name=req.full_name.strip(),
        email=req.email.strip(),
        password_hash=hash_password(req.password),
        role=req.role,
        department=req.department,
        faculty_id=req.faculty_id,
        batch_id=req.batch_id,
        roll_number=req.roll_number,
        is_active=True,
        is_demo=req.is_demo,
    )
    db.add(u)
    db.flush()
    db.add(NotificationPreference(user_id=u.id, in_app_enabled=True, email_enabled=True, emergency_immediate=True))
    record_audit(
        db,
        action="ADMIN_CREATE_USER",
        entity_type="user_account",
        entity_id=u.id,
        actor=actor.username,
        summary=f"Provisioned {u.role} account '{u.username}' ({u.department or 'Institution'})",
        workspace="demo" if u.is_demo else "real",
    )
    db.commit()
    db.refresh(u)
    return _serialize_user_payload(u)


@router.put("/users/{user_id}")
def update_user_account(
    user_id: int,
    req: UserUpdateRequest,
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    u = db.query(UserAccount).filter(UserAccount.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User account not found.")
    if req.role is not None:
        if req.role not in ALL_ROLES:
            raise HTTPException(status_code=400, detail=f"Invalid role '{req.role}'.")
        u.role = req.role
    if req.full_name is not None:
        u.full_name = req.full_name.strip()
    if req.email is not None:
        u.email = req.email.strip()
    if req.department is not None:
        u.department = req.department or None
    if req.faculty_id is not None:
        u.faculty_id = req.faculty_id
    if req.batch_id is not None:
        u.batch_id = req.batch_id
    if req.roll_number is not None:
        u.roll_number = req.roll_number
    if req.is_active is not None:
        u.is_active = req.is_active
    record_audit(
        db,
        action="ADMIN_UPDATE_USER",
        entity_type="user_account",
        entity_id=u.id,
        actor=actor.username,
        summary=f"Updated account '{u.username}' (role={u.role}, active={u.is_active})",
        workspace="demo" if u.is_demo else "real",
    )
    db.commit()
    db.refresh(u)
    return _serialize_user_payload(u)


@router.post("/users/{user_id}/reset-password")
def admin_reset_password(
    user_id: int,
    req: AdminResetPasswordRequest,
    actor: ActorPrincipal = Depends(require_roles("super_admin", "campus_admin", "admin")),
    db: DBSession = Depends(get_db),
):
    u = db.query(UserAccount).filter(UserAccount.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User account not found.")
    u.password_hash = hash_password(req.new_password)
    u.must_reset_password = True
    record_audit(
        db,
        action="ADMIN_RESET_PASSWORD",
        entity_type="user_account",
        entity_id=u.id,
        actor=actor.username,
        summary=f"Reset password for '{u.username}'",
        workspace="demo" if u.is_demo else "real",
    )
    db.commit()
    return {"reset": True, "username": u.username}
