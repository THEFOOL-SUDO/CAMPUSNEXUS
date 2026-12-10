# CAMPUSNEXUS — Security, RBAC & Data Isolation Controls

## Workspace Boundary Isolation
- All operational tables (`faculty`, `buildings`, `floors`, `rooms`, `batches`, `courses`, `sessions`, `timetable_versions`, `disruptions`, `audit_logs`, `background_jobs`, `import_batches`, `notifications`) are partitioned by `workspace` (`"demo"` | `"real"`).
- Real Institution Workspace (`X-Workspace: real`) rejects unauthenticated write operations with `HTTP 401` and rejects Demo Persona tokens (`is_demo=True`) with `HTTP 403`.
- `POST /api/workspaces/demo/reset` clears availability/disruptions strictly inside `workspace == "demo"` and requires `super_admin` or `campus_admin` role.

## 6-Role RBAC (`backend/app/auth.py`)
- Roles: `super_admin`, `campus_admin`, `hod`, `faculty`, `student`, `maintenance_admin`.
- Password hashing uses per-user random salt + `hashlib.scrypt` and constant-time `hmac.compare_digest`.
- Access tokens are HMAC-SHA256 signed server-side (`CAMPUSNEXUS_SECRET_KEY`).
- Backend `require_roles(...)` and `enforce_hod_department(...)` guard CRUD mutations, imports, solver execution, rollbacks, and geometry edits server-side (verified in `test_rbac_6_roles_hod_scoping_resilience_and_notifications`).
- In-memory sliding-window rate limiting (`check_rate_limit`) throttles `/api/auth/login` and `/api/auth/demo-login`.

## AI & Upload Safeguards
- Gemini API keys (`GEMINI_API_KEY`) stay strictly server-side; copilot uses read-only DB queries and deterministic fallback.
- `.xlsx` / `.xls` / `.csv` uploads enforce 5 MB ceiling, zip-bomb checks, macro-free `data_only=True` parsing, and CSV formula sanitization.
- Plan reference uploads in `CampusEditorModal` validate image/SVG/JSON extensions (`<= 2 MB`) without executing scripts.
