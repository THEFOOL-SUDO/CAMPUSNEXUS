from io import BytesIO
import os
import tempfile
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.auth import ensure_default_accounts
from app.database import get_db
from app.main import create_app
from app.migrations import run_safe_migrations
from app.seed import seed_database


@pytest.fixture()
def test_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    eng = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    run_safe_migrations(eng)

    db = TestingSessionLocal()
    seed_database(db, force=True)
    ensure_default_accounts(db)
    db.commit()
    db.close()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as client:
        yield client, TestingSessionLocal

    eng.dispose()
    Path(db_path).unlink(missing_ok=True)


def _make_workbook_bytes(sheets: dict[str, list[list]]) -> bytes:
    wb = openpyxl.Workbook()
    first = True
    for name, rows in sheets.items():
        ws = wb.active if first else wb.create_sheet(name)
        ws.title = name
        first = False
        for row in rows:
            ws.append(row)
    buf = BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


def test_multisheet_xlsx_import_dryrun_rollback_and_real_schedule(test_client):
    client, _ = test_client

    # 1. Template download
    tpl = client.get("/api/imports/template?format=xlsx")
    assert tpl.status_code == 200
    assert tpl.content[:2] == b"PK"

    # 2. Unauthenticated write to Real Institution Workspace -> 401
    bad_wb = _make_workbook_bytes({
        "Rooms": [
            ["room_code", "name", "building", "floor", "capacity", "room_type"],
            ["REAL-R1", "Real Room 1", "Real Block", 1, 60, "classroom"],
        ]
    })
    unauth = client.post(
        "/api/imports/commit",
        headers={"X-Workspace": "real"},
        files={"file": ("unauth.xlsx", bad_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "false", "duplicate_policy": "skip", "sheet_configs_json": "{}"},
    )
    assert unauth.status_code == 401

    # 3. Demo student token rejected in Real Workspace -> 403
    stu_tok = client.post("/api/auth/demo-login", json={"role": "student"}).json()["access_token"]
    cross_ws = client.post(
        "/api/imports/commit",
        headers={"X-Workspace": "real", "Authorization": f"Bearer {stu_tok}"},
        files={"file": ("cross.xlsx", bad_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "false", "duplicate_policy": "skip", "sheet_configs_json": "{}"},
    )
    assert cross_ws.status_code == 403

    # 4. Authenticate as Real Super Admin
    admin_pass = os.environ.get("CAMPUSNEXUS_ADMIN_PASS", "RMKCET#Campus2026")
    login_res = client.post("/api/auth/login", json={"username": "rmkcet_admin", "password": admin_pass})
    assert login_res.status_code == 200
    real_headers = {
        "X-Workspace": "real",
        "Authorization": f"Bearer {login_res.json()['access_token']}",
    }

    # 5. Atomic rollback when one row fails validation
    invalid_wb = _make_workbook_bytes({
        "Rooms": [
            ["room_code", "name", "building", "floor", "capacity", "room_type"],
            ["REAL-VALID1", "Valid Room", "Real Block A", 1, 60, "classroom"],
            ["REAL-BAD1", "Tiny Invalid Room", "Real Block A", 1, 2, "classroom"],
        ]
    })
    rb_res = client.post(
        "/api/imports/commit",
        headers=real_headers,
        files={"file": ("bad_rows.xlsx", invalid_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "false", "duplicate_policy": "skip", "sheet_configs_json": "{}"},
    )
    assert rb_res.status_code == 200
    rb_data = rb_res.json()
    assert rb_data["committed"] is False
    assert rb_data["rolled_back"] is True
    assert rb_data["summary"]["errors"] == 1
    assert client.get("/api/rooms", headers=real_headers).json() == []  # zero partial writes

    # Error CSV downloadable
    err_csv = client.get(f"/api/imports/batches/{rb_data['import_batch_id']}/errors.csv", headers=real_headers)
    assert err_csv.status_code == 200
    assert "Capacity must be an integer between 5 and 500" in err_csv.text

    # 6. Multi-sheet valid workbook -> dry_run + commit + idempotent skip + Real CP-SAT solve
    valid_wb = _make_workbook_bytes({
        "Rooms": [
            ["room_code", "name", "building", "floor", "capacity", "room_type", "equipment"],
            ["REAL-101", "RMKCET Hall 101", "RMKCET Main", 1, 65, "classroom", "Projector"],
            ["REAL-L1", "RMKCET Lab 01", "RMKCET Main", 2, 65, "laboratory", "GPU Workstations"],
        ],
        "Faculty": [
            ["faculty_code", "name", "email", "department", "specialization", "max_workload"],
            ["RF-01", "Dr. S. Brindha", "brindha@rmkcet.example", "CSE", "AI", 16],
        ],
        "Batches": [
            ["batch_code", "name", "department", "year", "strength"],
            ["R-CSE-2A", "Real CSE 2A", "CSE", 2, 55],
        ],
        "Courses": [
            ["course_code", "name", "department", "weekly_hours", "required_room_type", "required_equipment", "batch_codes", "faculty_codes"],
            ["RCS101", "AI Systems", "CSE", 3, "classroom", "Projector", "R-CSE-2A", "RF-01"],
            ["RCS102L", "GPU Computing Lab", "CSE", 2, "laboratory", "GPU Workstations", "R-CSE-2A", "RF-01"],
        ],
    })

    ins = client.post(
        "/api/imports/inspect",
        headers=real_headers,
        files={"file": ("campus.xlsx", valid_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert ins.status_code == 200
    assert ins.json()["total_rows"] == 6

    dry = client.post(
        "/api/imports/commit",
        headers=real_headers,
        files={"file": ("campus.xlsx", valid_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "true", "duplicate_policy": "skip", "sheet_configs_json": "{}"},
    ).json()
    assert dry["status"] == "DRY_RUN_VALID"
    assert client.get("/api/rooms", headers=real_headers).json() == []

    commit = client.post(
        "/api/imports/commit",
        headers=real_headers,
        files={"file": ("campus.xlsx", valid_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "false", "duplicate_policy": "skip", "sheet_configs_json": "{}"},
    ).json()
    assert commit["committed"] is True
    assert commit["summary"]["created"] == 6

    # Idempotent re-import skips existing
    reimp = client.post(
        "/api/imports/commit",
        headers=real_headers,
        files={"file": ("campus.xlsx", valid_wb, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "false", "duplicate_policy": "skip", "sheet_configs_json": "{}"},
    ).json()
    assert reimp["summary"]["created"] == 0
    assert reimp["summary"]["skipped"] == 6

    # Export real workspace workbook
    exp = client.get("/api/imports/export", headers=real_headers)
    assert exp.status_code == 200
    assert exp.content[:2] == b"PK"

    # Generate OR-Tools timetable strictly in Real Workspace
    gen_real = client.post(
        "/api/scheduler/generate",
        headers=real_headers,
        json={"label": "Real Campus Schedule", "activate_if_valid": True, "blocked_periods": [4]},
    )
    assert gen_real.status_code == 200
    gdata = gen_real.json()
    assert gdata["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert gdata["allocated_count"] == 5
    assert all(a["period"] != 4 for a in gdata["allocations"])  # Lunch slot P4 respected!


def test_crud_dependency_checks_and_xlsx_reports(test_client):
    client, _ = test_client
    v1 = client.post("/api/scheduler/generate", json={"label": "Dep Check v1", "activate_if_valid": True}).json()
    assert v1["allocated_count"] > 0

    rooms = client.get("/api/rooms").json()
    used_room_id = v1["allocations"][0]["room_id"]
    dep_fail = client.delete(f"/api/rooms/{used_room_id}")
    assert dep_fail.status_code == 409
    assert "dependencies" in dep_fail.json()["detail"]

    # Excel report export
    xlsx_rep = client.get("/api/reports/export?report_type=weekly_timetable&format=xlsx")
    assert xlsx_rep.status_code == 200
    wb = openpyxl.load_workbook(BytesIO(xlsx_rep.content), read_only=True)
    assert wb.active.max_row >= 6
    wb.close()


def test_rbac_6_roles_hod_scoping_resilience_and_notifications(test_client):
    client, _ = test_client

    # Student persona token blocked from scheduler & CRUD mutations
    stu_tok = client.post("/api/auth/demo-login", json={"role": "student"}).json()["access_token"]
    stu_res = client.post(
        "/api/scheduler/generate",
        headers={"Authorization": f"Bearer {stu_tok}"},
        json={"label": "Should Fail"},
    )
    assert stu_res.status_code == 403

    # HOD (CSE) cannot create batch for MECH -> 403, allowed for CSE -> 201
    hod_tok = client.post("/api/auth/demo-login", json={"role": "hod"}).json()["access_token"]
    hod_headers = {"Authorization": f"Bearer {hod_tok}"}
    mech_batch = client.post(
        "/api/batches",
        headers=hod_headers,
        json={"batch_code": "MECH-HOD-TEST", "name": "Test", "department": "MECH", "year": 2, "strength": 50},
    )
    assert mech_batch.status_code == 403
    cse_batch = client.post(
        "/api/batches",
        headers=hod_headers,
        json={"batch_code": "CSE-HOD-TEST", "name": "Test CSE", "department": "CSE", "year": 2, "strength": 50},
    )
    assert cse_batch.status_code == 201
    assert client.delete(f"/api/batches/{cse_batch.json()['id']}", headers=hod_headers).status_code == 200

    # Validated activation creates notification; mark read works
    admin_tok = client.post("/api/auth/demo-login", json={"role": "campus_admin"}).json()["access_token"]
    gen = client.post(
        "/api/scheduler/generate",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"label": "Notify Test v1", "activate_if_valid": True},
    ).json()
    assert gen["validation_passed"] is True

    notif_res = client.get("/api/notifications", headers={"Authorization": f"Bearer {stu_tok}"}).json()
    assert notif_res["unread_count"] >= 1
    first_id = notif_res["notifications"][0]["id"]
    assert client.post(f"/api/notifications/{first_id}/read").status_code == 200

    # Resilience score endpoint returns formula & composite
    rs = client.get("/api/scheduler/resilience-score").json()
    assert rs["has_versions"] is True
    assert 0.0 <= rs["focused"]["resilience_score"] <= 100.0
    assert "formula" in rs
