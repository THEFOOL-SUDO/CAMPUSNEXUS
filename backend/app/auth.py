import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session as DBSession

from app.database import get_db
from app.models import Batch, Faculty, UserAccount
from app.workspace import get_workspace

ALL_ROLES = (
    "super_admin",
    "campus_admin",
    "admin",
    "hod",
    "department_coordinator",
    "faculty",
    "staff",
    "student",
    "maintenance_admin",
)


def role_tier(role: str) -> str:
    r = (role or "").lower()
    if r in ("super_admin", "campus_admin", "admin", "maintenance_admin"):
        return "ADMIN"
    if r in ("hod", "department_coordinator"):
        return "HOD"
    if r in ("faculty", "staff"):
        return "STAFF"
    if r == "student":
        return "STUDENT"
    return "ANONYMOUS"

# Server-side signing secret (never leaked to frontend)
_SIGNING_SECRET = os.environ.get("CAMPUSNEXUS_SECRET_KEY") or secrets.token_hex(32)
_TOKEN_TTL_SECONDS = 8 * 3600

# In-memory sliding-window rate limiter per client IP + bucket
_RATE_BUCKETS: Dict[str, List[float]] = defaultdict(list)


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"),
        salt=bytes.fromhex(salt_hex),
        n=2**14,
        r=8,
        p=1,
    )
    return f"scrypt${salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, expected_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        dk = hashlib.scrypt(
            password.encode("utf-8"),
            salt=bytes.fromhex(salt_hex),
            n=2**14,
            r=8,
            p=1,
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def create_access_token(user: UserAccount) -> str:
    payload = {
        "sub": user.username,
        "uid": user.id,
        "full_name": user.full_name,
        "role": user.role,
        "role_tier": role_tier(user.role),
        "department": user.department,
        "faculty_id": user.faculty_id,
        "batch_id": user.batch_id,
        "roll_number": user.roll_number,
        "is_demo": user.is_demo,
        "exp": int(time.time()) + _TOKEN_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_SIGNING_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def decode_access_token(token: str) -> Optional[Dict]:
    try:
        b64, sig = token.split(".", 1)
        expected_sig = hmac.new(_SIGNING_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = b64 + "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


@dataclass
class ActorPrincipal:
    username: str
    full_name: str
    role: str
    department: Optional[str]
    is_demo: bool
    authenticated: bool
    user_id: Optional[int] = None
    faculty_id: Optional[int] = None
    batch_id: Optional[int] = None
    roll_number: Optional[str] = None


def check_rate_limit(request: Request, bucket: str = "api", limit: int = 120, window_seconds: int = 60) -> None:
    if os.environ.get("CAMPUSNEXUS_DISABLE_RATE_LIMIT") == "1":
        return
    ip = request.client.host if request.client else "local"
    key = f"{bucket}:{ip}"
    now = time.time()
    recent = [ts for ts in _RATE_BUCKETS[key] if now - ts < window_seconds]
    if len(recent) >= limit:
        raise HTTPException(status_code=429, detail="Too many requests; slow down and retry shortly.")
    recent.append(now)
    _RATE_BUCKETS[key] = recent


def ensure_default_accounts(db: DBSession) -> None:
    """Seed clearly flagged Demo personas plus initial Real Admin credential if absent."""
    demo_cse_fac = db.query(Faculty).filter(Faculty.workspace == "demo", Faculty.department == "CSE").order_by(Faculty.id.asc()).first()
    demo_cse_fac_2 = db.query(Faculty).filter(Faculty.workspace == "demo", Faculty.department == "CSE").order_by(Faculty.id.asc()).offset(1).first()
    demo_cse_batch = db.query(Batch).filter(Batch.workspace == "demo", Batch.batch_code == "CSE-2A").first()

    demo_seeds = [
        ("demo_super_admin", "Dr. Karthik Natarajan (Demo Super Admin)", "super@demo.rmkcet.example", "super_admin", None, None, None, None, True),
        ("demo_campus_admin", "Meenakshi Sundaram (Demo Campus Admin)", "admin@demo.rmkcet.example", "campus_admin", None, None, None, None, True),
        ("demo_hod_cse", "Dr. Aravind Ramanathan (Demo HOD - CSE)", "hod.cse@demo.rmkcet.example", "hod", "CSE", demo_cse_fac.id if demo_cse_fac else None, None, None, True),
        ("demo_coordinator", "Prof. Sangeetha Lakshmi (Demo Coordinator - CSE)", "coord.cse@demo.rmkcet.example", "department_coordinator", "CSE", None, None, None, True),
        ("demo_faculty", "Prof. Nithya Prakash (Demo Staff)", "faculty@demo.rmkcet.example", "faculty", "CSE", (demo_cse_fac_2 or demo_cse_fac).id if (demo_cse_fac_2 or demo_cse_fac) else None, None, None, True),
        ("demo_student", "Kavin Kumar (Demo Student - CSE-2A)", "student@demo.rmkcet.example", "student", "CSE", None, demo_cse_batch.id if demo_cse_batch else None, "111724104001", True),
        ("demo_maint", "Selvakumar (Demo Maintenance Admin)", "maint@demo.rmkcet.example", "maintenance_admin", None, None, None, None, True),
    ]
    for uname, fname, email, role, dept, fid, bid, roll, is_demo in demo_seeds:
        existing = db.query(UserAccount).filter(UserAccount.username == uname).first()
        if not existing:
            db.add(
                UserAccount(
                    username=uname,
                    full_name=fname,
                    email=email,
                    password_hash=hash_password(os.environ.get("CAMPUSNEXUS_DEMO_PASS", "Demo@RMKCET2026")),
                    role=role,
                    department=dept,
                    faculty_id=fid,
                    batch_id=bid,
                    roll_number=roll,
                    is_active=True,
                    is_demo=is_demo,
                )
            )
        else:
            if fid and not existing.faculty_id:
                existing.faculty_id = fid
            if bid and not existing.batch_id:
                existing.batch_id = bid
            if roll and not existing.roll_number:
                existing.roll_number = roll
    # Initial Real Institution Admin account configurable via env
    if not db.query(UserAccount).filter(UserAccount.username == "rmkcet_admin").first():
        db.add(
            UserAccount(
                username="rmkcet_admin",
                full_name="RMKCET Institution Administrator",
                email="admin@rmkcet.ac.in",
                password_hash=hash_password(os.environ.get("CAMPUSNEXUS_ADMIN_PASS", "RMKCET#Campus2026")),
                role="super_admin",
                department=None,
                is_active=True,
                is_demo=False,
            )
        )
    db.flush()


def get_current_actor(
    request: Request,
    workspace: str = Depends(get_workspace),
    db: DBSession = Depends(get_db),
) -> ActorPrincipal:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        claims = decode_access_token(token)
        if not claims:
            raise HTTPException(status_code=401, detail="Invalid or expired authentication token.")
        if workspace == "real" and claims.get("is_demo"):
            raise HTTPException(
                status_code=403,
                detail="Demo persona tokens cannot access or mutate Real Institution Workspace.",
            )
        r_name = claims.get("role", "student")
        if workspace == "demo" and not claims.get("is_demo") and role_tier(r_name) != "ADMIN":
            raise HTTPException(
                status_code=403,
                detail="Admin-only Demo Workspace cannot be accessed by non-admin institutional accounts.",
            )
        return ActorPrincipal(
            username=claims["sub"],
            full_name=claims.get("full_name", claims["sub"]),
            role=r_name,
            department=claims.get("department"),
            is_demo=bool(claims.get("is_demo", False)),
            authenticated=True,
            user_id=claims.get("uid"),
            faculty_id=claims.get("faculty_id"),
            batch_id=claims.get("batch_id"),
            roll_number=claims.get("roll_number"),
        )

    # Unauthenticated access in Real Institution Workspace is strictly non-privileged on mutations
    if workspace == "real":
        return ActorPrincipal(
            username="anonymous_real",
            full_name="Unauthenticated Visitor",
            role="anonymous",
            department=None,
            is_demo=False,
            authenticated=False,
        )

    # Demo Workspace default interactive session (clearly flagged demo context)
    return ActorPrincipal(
        username="demo_campus_admin",
        full_name="Campus Admin (Demo Default)",
        role="campus_admin",
        department=None,
        is_demo=True,
        authenticated=False,
    )


def require_roles(*allowed_roles: str):
    """FastAPI dependency enforcing RBAC roles server-side (and rejecting unauthenticated Real writes)."""
    def _dep(
        workspace: str = Depends(get_workspace),
        actor: ActorPrincipal = Depends(get_current_actor),
    ) -> ActorPrincipal:
        if workspace == "real" and not actor.authenticated:
            raise HTTPException(
                status_code=401,
                detail="Authentication required for Real Institution Workspace operations.",
            )
        normalized_allowed = set(allowed_roles)
        if "admin" in normalized_allowed or "campus_admin" in normalized_allowed:
            normalized_allowed.update({"admin", "campus_admin", "super_admin"})
        if "staff" in normalized_allowed or "faculty" in normalized_allowed:
            normalized_allowed.update({"staff", "faculty"})
        if actor.role not in normalized_allowed and actor.role != "super_admin":
            raise HTTPException(
                status_code=403,
                detail=f"Role '{actor.role}' is not authorized for this action. Required: {', '.join(allowed_roles)}.",
            )
        return actor

    return _dep


def get_role_capabilities(role: str) -> Dict[str, bool]:
    tier = role_tier(role)
    is_admin = tier == "ADMIN"
    is_hod = tier == "HOD"
    is_staff = tier == "STAFF"
    is_student = tier == "STUDENT"
    return {
        "can_edit_studio_draft": is_admin or is_hod,
        "can_publish_timetable": is_admin,
        "can_manage_calendar": is_admin or is_hod,
        "can_manage_imports": is_admin or is_hod,
        "can_trigger_reschedule": is_admin or is_hod,
        "can_manage_users": is_admin,
        "can_access_demo_mode": is_admin,
        "can_approve_leave": is_admin or is_hod,
        "can_submit_leave": is_admin or is_hod or is_staff,
        "can_update_syllabus": is_admin or is_hod or is_staff,
        "can_reveal_report_identity": is_admin or is_hod,
        "can_submit_student_report": is_student or is_admin,
        "can_report_disruption": role in ("super_admin", "campus_admin", "admin", "hod", "department_coordinator", "maintenance_admin", "faculty", "staff"),
    }


def enforce_hod_department(actor: ActorPrincipal, department: Optional[str]) -> None:
    if actor.role in ("hod", "department_coordinator") and actor.department and department and actor.department != department:
        raise HTTPException(
            status_code=403,
            detail=f"{actor.role.upper()} scoped to '{actor.department}' cannot modify department '{department}'.",
        )
