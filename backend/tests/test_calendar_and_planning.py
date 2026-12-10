import os
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import create_app
from app.schemas import GenerateRequest
from app.seed import seed_database
from app.services.timetable_service import generate_timetable


@pytest.fixture()
def cal_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_url = f"sqlite:///{db_path}"
    eng = create_engine(test_url, connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    Base.metadata.create_all(bind=eng)

    db = TestingSessionLocal()
    seed_database(db, force=True)
    generate_timetable(db, GenerateRequest(label="Cal Baseline v1", activate_if_valid=True), workspace="demo")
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
        yield client

    eng.dispose()
    if os.path.exists(db_path):
        os.remove(db_path)


def test_calendar_effective_schedule_holidays_special_saturday_and_isolation(cal_client):
    # Demo workspace seeds synthetic calendar cleanly; Real workspace remains empty
    demo_years = cal_client.get("/api/calendar/years?workspace=demo").json()
    real_years = cal_client.get("/api/calendar/years?workspace=real").json()
    assert len(demo_years["years"]) == 1
    assert len(real_years["years"]) == 0

    # Institutional Holiday on 2026-10-02 suspends regular classes
    hol = cal_client.get("/api/calendar/effective-schedule?date=2026-10-02&workspace=demo").json()
    assert hol["is_working_day"] is False
    assert len(hol["scheduled_sessions"]) == 0
    assert len(hol["suspended_sessions"]) > 0

    # Special Working Saturday on 2026-10-10 follows Tuesday timetable pattern
    sat = cal_client.get("/api/calendar/effective-schedule?date=2026-10-10&workspace=demo").json()
    assert sat["calendar_weekday"] == "Saturday"
    assert sat["is_working_day"] is True
    assert sat["is_special_working_day"] is True
    assert sat["effective_weekday"] == "Tuesday"
    assert len(sat["scheduled_sessions"]) > 0

    # Impact preview detects sessions on a normal Monday (2026-10-05)
    imp = cal_client.post(
        "/api/calendar/impact-preview?workspace=demo",
        json={
            "start_date": "2026-10-05",
            "end_date": "2026-10-05",
            "blocks_regular_classes": True,
            "affected_periods": [1, 2, 3, 4],
            "affected_room_ids": [],
        },
    ).json()
    assert imp["impacted_sessions_count"] > 0


def test_calendar_aware_solver_and_department_scope(cal_client):
    # Create a WEEKLY recurring calendar event blocking Period 8 globally
    ay_id = cal_client.get("/api/calendar/years?workspace=demo").json()["years"][0]["id"]
    ev_res = cal_client.post(
        "/api/calendar/events?workspace=demo",
        json={
            "academic_year_id": ay_id,
            "title": "Weekly Institutional Mentor Hour (P8)",
            "category": "working_day",
            "start_date": "2026-08-03",
            "end_date": "2026-12-18",
            "is_full_day": False,
            "affected_periods": [8],
            "recurrence_rule": "WEEKLY",
            "blocks_regular_classes": True,
        },
    )
    assert ev_res.status_code == 200, ev_res.text

    # Generate Calendar-Aware timetable scoped cleanly to academic_year_id
    gen_res = cal_client.post(
        "/api/scheduler/generate?workspace=demo",
        json={
            "label": "Calendar-Aware P8 Blocked Run",
            "academic_year_id": ay_id,
            "activate_if_valid": True,
        },
    )
    assert gen_res.status_code == 200, gen_res.text
    ver = gen_res.json()
    assert ver["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert ver["validation_passed"] is True
    assert ver["explanation"].get("calendar_aware") is True
    # Zero sessions placed in blocked Period 8
    assert all(a["period"] != 8 for a in ver["allocations"])

    # Readiness endpoint reports 10 steps
    ready = cal_client.get("/api/planning/readiness?workspace=demo").json()
    assert ready["total_steps"] == 10
    assert ready["ready_steps"] >= 9


def test_excel_calendar_analyze_plan_and_commit_to_real_workspace(cal_client):
    import io
    from datetime import datetime
    import openpyxl

    # Template download works
    tmpl = cal_client.get("/api/calendar/template")
    assert tmpl.status_code == 200
    assert len(tmpl.content) > 500

    # Create college-style Excel workbook with title banner row, datetime cells, and DD/MM/YYYY strings
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "RMKCET Academic Calendar"
    ws.append(["R.M.K. College of Engineering and Technology — Academic Calendar 2026-27"])
    ws.append(["Date", "End Date", "Particulars", "Working Status", "Department"])
    ws.append([datetime(2026, 7, 15), datetime(2026, 7, 15), "Odd Semester Reopening", "Working", "ALL"])
    ws.append(["14/01/2027", "16/01/2027", "Pongal Festival Holiday", "", "ALL"])
    ws.append(["12/09/2026", "12/09/2026", "Compensatory Saturday (Follows Wednesday)", "Working", "ALL"])
    ws.append(["14/09/2026", "16/09/2026", "CIA-I Internal Assessment Forenoon", "", "ALL"])
    ws.append(["10/12/2026", "22/12/2026", "End Semester University Examination", "", "ALL"])

    buf = io.BytesIO()
    wb.save(buf)
    wb.close()

    # Step 1: Analyze Excel without mutating DB
    an_res = cal_client.post(
        "/api/calendar/analyze-excel?workspace=real",
        files={"file": ("rmkcet_cal.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert an_res.status_code == 200, an_res.text
    plan = an_res.json()
    assert plan["detected_academic_year"]["start_date"] == "2026-07-15"
    assert plan["detected_academic_year"]["end_date"] == "2027-01-16"
    assert len(plan["proposed_semesters"]) == 2
    assert plan["summary"]["holidays"] >= 1
    assert plan["summary"]["examinations"] >= 1
    assert plan["summary"]["assessments"] >= 1
    assert plan["summary"]["special_working_days"] >= 1

    # Verify Real workspace is still empty before commit
    assert len(cal_client.get("/api/calendar/events?workspace=real").json()) == 0

    # Step 2: Unauthenticated commit to Real workspace is blocked (401)
    unauth = cal_client.post("/api/calendar/commit-excel?workspace=real", json={"plan": plan})
    assert unauth.status_code == 401

    # Step 3: Authenticated Real Admin commit succeeds
    login = cal_client.post(
        "/api/auth/login",
        json={"username": "rmkcet_admin", "password": os.environ.get("CAMPUSNEXUS_ADMIN_PASS", "RMKCET#Campus2026")},
    )
    assert login.status_code == 200
    hdr = {"Authorization": f"Bearer {login.json()['access_token']}"}
    com = cal_client.post(
        "/api/calendar/commit-excel?workspace=real",
        json={"plan": plan, "replace_existing_year_events": True},
        headers=hdr,
    )
    assert com.status_code == 200, com.text
    assert com.json()["committed"] is True
    assert com.json()["events_created"] == plan["summary"]["planned_events"]

    # Verify Real calendar renders imported Special Working Saturday as Wednesday
    eff = cal_client.get("/api/calendar/effective-schedule?date=2026-09-12&workspace=real").json()
    assert eff["is_working_day"] is True
    assert eff["is_special_working_day"] is True
    assert eff["effective_weekday"] == "Wednesday"

