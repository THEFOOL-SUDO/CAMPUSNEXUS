import io
import os
import tempfile
from datetime import datetime, timedelta, timezone

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.auth import ensure_default_accounts
from app.database import Base, get_db
from app.main import create_app
from app.models import Batch, Course, Faculty, TimetableVersion
from app.schemas import GenerateRequest
from app.seed import seed_database
from app.services.timetable_service import generate_timetable


@pytest.fixture()
def evo_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_url = f"sqlite:///{db_path}"
    eng = create_engine(test_url, connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    Base.metadata.create_all(bind=eng)

    db = TestingSessionLocal()
    seed_database(db, force=True)
    ensure_default_accounts(db)
    generate_timetable(db, GenerateRequest(label="Evolution Baseline v1", activate_if_valid=True), workspace="demo")
    db.commit()
    db.close()

    os.environ["CAMPUSNEXUS_DISABLE_RATE_LIMIT"] = "1"
    app = create_app()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, TestingSessionLocal

    eng.dispose()
    if os.path.exists(db_path):
        os.remove(db_path)


def _demo_token(client: TestClient, role: str) -> str:
    res = client.post("/api/auth/demo-login", json={"role": role})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _real_login(client: TestClient, username: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _next_weekday_str(offset_days: int = 1) -> str:
    d = datetime.now(timezone.utc).date() + timedelta(days=offset_days)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d.isoformat()


def test_user_management_rbac_and_demo_boundary(evo_client):
    client, _ = evo_client
    admin_tok = _real_login(client, "rmkcet_admin", "RMKCET#Campus2026")
    hod_tok = _demo_token(client, "hod")
    staff_tok = _demo_token(client, "faculty")
    student_tok = _demo_token(client, "student")

    # Non-admins cannot list or provision users
    for tok in (hod_tok, staff_tok, student_tok):
        r = client.get("/api/users", headers={"Authorization": f"Bearer {tok}", "X-Workspace": "demo"})
        assert r.status_code == 403

    # Admin provisions a Real Student & Real Staff account
    created_stu = client.post(
        "/api/users",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "real"},
        json={
            "username": "real_stu_ece",
            "full_name": "Priya Dharshini",
            "email": "priya.ece@rmkcet.ac.in",
            "password": "Pass#RMKCET1",
            "role": "student",
            "department": "ECE",
            "roll_number": "111724106012",
            "is_demo": False,
        },
    )
    assert created_stu.status_code == 200, created_stu.text
    uid = created_stu.json()["id"]

    # Admin can update role & reset password
    upd = client.put(
        f"/api/users/{uid}",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "real"},
        json={"department": "CSE", "is_active": True},
    )
    assert upd.status_code == 200
    assert upd.json()["department"] == "CSE"

    rst = client.post(
        f"/api/users/{uid}/reset-password",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "real"},
        json={"new_password": "Reset#RMKCET2"},
    )
    assert rst.status_code == 200

    # Real student logs in with reset password
    real_stu_tok = _real_login(client, "real_stu_ece", "Reset#RMKCET2")

    # CRITICAL ISOLATION: Real non-admin student is strictly blocked from Demo Workspace!
    blocked_demo = client.get(
        "/api/syllabi",
        headers={"Authorization": f"Bearer {real_stu_tok}", "X-Workspace": "demo"},
    )
    assert blocked_demo.status_code == 403

    # Real student CAN change their own password
    cp = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {real_stu_tok}", "X-Workspace": "real"},
        json={"current_password": "Reset#RMKCET2", "new_password": "NewUser#2026"},
    )
    assert cp.status_code == 200
    _real_login(client, "real_stu_ece", "NewUser#2026")


def test_departments_and_batch_calendars(evo_client):
    client, _ = evo_client
    admin_tok = _demo_token(client, "campus_admin")
    depts = client.get("/api/departments", headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"})
    assert depts.status_code == 200
    codes = {d["code"] for d in depts.json()}
    assert {"CSE", "AI&DS", "ECE"}.issubset(codes)

    bcs = client.get("/api/calendar/batch-calendars", headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"})
    assert bcs.status_code == 200
    years = {bc["year_of_study"] for bc in bcs.json()}
    assert {1, 2, 3, 4}.issubset(years)


def test_syllabus_ownership_and_deficit_weighted_substitute_engine(evo_client):
    client, SessionLocal = evo_client
    staff_tok = _demo_token(client, "faculty")
    hod_tok = _demo_token(client, "hod")
    student_tok = _demo_token(client, "student")

    # 1. List syllabi as CSE staff (automatically scoped to their assigned courses)
    syls = client.get("/api/syllabi", headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"})
    assert syls.status_code == 200
    staff_syls = syls.json()
    assert len(staff_syls) >= 1

    # Find an incomplete topic in staff's own syllabus and mark it completed
    own_syl = staff_syls[0]
    topic_id = None
    for u in own_syl["units"]:
        for t in u["topics"]:
            if not t["is_completed"]:
                topic_id = t["id"]
                break
        if topic_id:
            break
    assert topic_id is not None

    upd = client.put(
        f"/api/syllabi/topics/{topic_id}/progress",
        headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"},
        json={"is_completed": True, "hours_spent": 3.0, "remarks": "Covered in Demo test"},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["actual_completion_pct"] >= own_syl["actual_completion_pct"]

    # Check progress audit logs
    logs = client.get(f"/api/syllabi/{own_syl['id']}/logs", headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"})
    assert logs.status_code == 200
    assert len(logs.json()) >= 1

    # Verify Student cannot mutate syllabus progress (403)
    stu_upd = client.put(
        f"/api/syllabi/topics/{topic_id}/progress",
        headers={"Authorization": f"Bearer {student_tok}", "X-Workspace": "demo"},
        json={"is_completed": False, "hours_spent": 0},
    )
    assert stu_upd.status_code == 403

    # Verify Staff cannot update an unassigned syllabus from another department (403)
    hod_all = client.get("/api/syllabi", headers={"Authorization": f"Bearer {_demo_token(client, 'campus_admin')}", "X-Workspace": "demo"}).json()
    other_syl = next((s for s in hod_all if s["department"] != "CSE"), None)
    if other_syl:
        other_tid = other_syl["units"][0]["topics"][0]["id"]
        forbidden = client.put(
            f"/api/syllabi/topics/{other_tid}/progress",
            headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"},
            json={"is_completed": True, "hours_spent": 2.0},
        )
        assert forbidden.status_code == 403

    # 2. Leave Submission -> HOD Approval -> Syllabus-Aware Substitute Proposals -> Publish -> Daily Overlay
    leave_date = _next_weekday_str(2)
    # Find a weekday where demo_faculty actually teaches in CSE so proposals are non-empty
    me_staff = client.get("/api/auth/me", headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"}).json()
    fac_id = me_staff["faculty_id"]
    for offset in range(1, 8):
        candidate_date = _next_weekday_str(offset)
        eff = client.get(
            f"/api/calendar/effective-schedule?date={candidate_date}&department=CSE",
            headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
        ).json()
        if eff.get("is_working_day") and any(s.get("faculty_id") == fac_id for s in eff.get("scheduled_sessions", [])):
            leave_date = candidate_date
            break

    lv = client.post(
        "/api/leaves",
        headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"},
        json={
            "start_date": leave_date,
            "end_date": leave_date,
            "is_full_day": True,
            "reason": "Medical checkup (automated test)",
            "is_emergency": False,
        },
    )
    assert lv.status_code == 200, lv.text
    leave_id = lv.json()["id"]

    # Staff cannot approve their own leave (403)
    assert client.post(
        f"/api/leaves/{leave_id}/review",
        headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"},
        json={"approve": True},
    ).status_code == 403

    # HOD approves leave -> auto-generates ranked substitute proposals
    rev = client.post(
        f"/api/leaves/{leave_id}/review",
        headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
        json={"approve": True, "review_notes": "Approved for substitute test"},
    )
    assert rev.status_code == 200, rev.text
    proposals = rev.json()["proposals"]
    assert isinstance(proposals, list)
    if proposals:
        top = proposals[0]
        assert "urgency_score" in top
        assert "syllabus_deficit_pct" in top
        assert "explanation" in top and len(top["explanation"]) > 10
        chosen_fid = top["substitute_faculty_id"]
        if chosen_fid:
            dec = client.post(
                f"/api/substitutes/{top['id']}/decide",
                headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
                json={"action": "approve", "chosen_faculty_id": chosen_fid},
            )
            assert dec.status_code == 200, dec.text
            assert dec.json()["status"] == "published"

            # Verify effective daily schedule shows the published substitute without mutating base TimetableVersion
            eff_after = client.get(
                f"/api/calendar/effective-schedule?date={leave_date}&department=CSE",
                headers={"Authorization": f"Bearer {student_tok}", "X-Workspace": "demo"},
            ).json()
            assert any(s.get("exception_applied") == "substitute" for s in eff_after.get("scheduled_sessions", []))


def test_student_anonymous_report_privacy_and_hod_audited_reveal(evo_client):
    client, SessionLocal = evo_client
    student_tok = _demo_token(client, "student")
    staff_tok = _demo_token(client, "faculty")
    hod_tok = _demo_token(client, "hod")

    # Student submits report in Demo Workspace
    rep_res = client.post(
        "/api/student-reports",
        headers={"Authorization": f"Bearer {student_tok}", "X-Workspace": "demo"},
        json={
            "category": "faculty_absent",
            "incident_date": _next_weekday_str(1),
            "period": 3,
            "department": "CSE",
            "description": "Faculty did not join P3 session without prior substitution alert.",
        },
    )
    assert rep_res.status_code == 200, rep_res.text
    rep_id = rep_res.json()["id"]

    # Staff view MUST NOT expose student identity or roll number
    staff_list = client.get(
        "/api/student-reports",
        headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"},
    )
    assert staff_list.status_code == 200
    found_for_staff = next((r for r in staff_list.json() if r["id"] == rep_id), None)
    assert found_for_staff is not None
    assert found_for_staff["identity_protected"] is True
    assert found_for_staff["reporter_display"] == "Anonymous Student"
    assert "student_name" not in found_for_staff
    assert "student_roll" not in found_for_staff

    # Staff CANNOT access protected identity reveal endpoint
    staff_reveal = client.get(
        f"/api/student-reports/{rep_id}/identity",
        headers={"Authorization": f"Bearer {staff_tok}", "X-Workspace": "demo"},
    )
    assert staff_reveal.status_code == 403

    # HOD CAN reveal identity with mandatory audit log created
    hod_reveal = client.get(
        f"/api/student-reports/{rep_id}/identity?reason=Verify+attendance+anomaly",
        headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
    )
    assert hod_reveal.status_code == 200, hod_reveal.text
    body = hod_reveal.json()
    assert body["report"]["student_roll"] == "111724104001"
    assert body["report"]["identity_protected"] is False
    assert len(body["access_history"]) == 1
    assert body["access_history"][0]["reason"] == "Verify attendance anomaly"

    # HOD updates resolution status
    rev = client.put(
        f"/api/student-reports/{rep_id}/review",
        headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
        json={"status": "resolved", "hod_internal_notes": "Assigned substitute faculty."},
    )
    assert rev.status_code == 200
    assert rev.json()["status"] == "resolved"


def test_multimodal_xlsx_extract_and_commit_real_workspace(evo_client):
    client, _ = evo_client
    admin_tok = _real_login(client, "rmkcet_admin", "RMKCET#Campus2026")

    # Build a clean Excel faculty sheet and extract + commit to Real Workspace
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Faculty"
    ws.append(["faculty_code", "name", "email", "department", "specialization", "max_workload"])
    ws.append(["RMK-CSE-101", "Dr. Anand Raj", "anand.cse@rmkcet.ac.in", "CSE", "Distributed Systems", 16])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    ext = client.post(
        "/api/multimodal-imports/extract",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "real"},
        files={"file": ("rmkcet_faculty.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"import_kind": "faculty"},
    )
    assert ext.status_code == 200, ext.text
    doc = ext.json()
    assert doc["extractor_mode"] == "deterministic"
    records = doc["extracted"]["records"]
    assert len(records) == 1

    commit = client.post(
        f"/api/multimodal-imports/{doc['doc_uuid']}/commit",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "real"},
        json={"reviewed_records": records, "publish_if_valid": False},
    )
    assert commit.status_code == 200, commit.text
    assert commit.json()["committed"] is True
    assert commit.json()["created"] == 1


def test_daily_sync_notifications_and_admin_18_step_guided_demo(evo_client):
    client, _ = evo_client
    admin_tok = _demo_token(client, "campus_admin")
    hod_tok = _demo_token(client, "hod")

    # 1. Notification preferences & email delivery log
    pref_upd = client.put(
        "/api/notifications/preferences",
        headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
        json={"in_app_enabled": True, "email_enabled": True, "emergency_immediate": True},
    )
    assert pref_upd.status_code == 200
    assert pref_upd.json()["email_enabled"] is True

    # 2. Idempotent 06:00 AM IST sync
    target_d = _next_weekday_str(3)
    sync1 = client.post(
        "/api/sync/run",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"},
        json={"sync_date": target_d, "force": False},
    )
    assert sync1.status_code == 200, sync1.text
    assert sync1.json()["timezone"] == "Asia/Kolkata"

    sync2 = client.post(
        "/api/sync/run",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"},
        json={"sync_date": target_d, "force": False},
    )
    assert sync2.status_code == 200
    assert sync2.json()["idempotent_hit"] is True

    # 3. Admin-only 18-Step Guided Demo execution check
    assert client.post(
        "/api/demo/run-guided",
        headers={"Authorization": f"Bearer {hod_tok}", "X-Workspace": "demo"},
    ).status_code == 403

    real_admin_tok = _real_login(client, "rmkcet_admin", "RMKCET#Campus2026")
    assert client.post(
        "/api/demo/run-guided",
        headers={"Authorization": f"Bearer {real_admin_tok}", "X-Workspace": "real"},
    ).status_code == 403

    guided = client.post(
        "/api/demo/run-guided",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"},
    )
    assert guided.status_code == 200, guided.text
    g_data = guided.json()
    assert g_data["status"] == "completed"
    assert g_data["completed_steps"] == 18
    assert len(g_data["steps"]) == 18
    assert g_data["steps"][-1]["step"] == 18

    emails = client.get(
        "/api/notifications/emails",
        headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"},
    )
    assert emails.status_code == 200
    if emails.json():
        em_id = emails.json()[0]["id"]
        retry = client.post(
            f"/api/notifications/emails/{em_id}/retry",
            headers={"Authorization": f"Bearer {admin_tok}", "X-Workspace": "demo"},
        )
        assert retry.status_code == 200
        assert retry.json()["attempts"] >= 2
