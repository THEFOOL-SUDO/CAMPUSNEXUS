import io
import os
import tempfile

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import create_app
from app.models import Course
from app.schemas import GenerateRequest
from app.seed import seed_database
from app.services.timetable_service import generate_timetable


@pytest.fixture()
def c_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_url = f"sqlite:///{db_path}"
    eng = create_engine(test_url, connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    Base.metadata.create_all(bind=eng)

    db = TestingSessionLocal()
    seed_database(db, force=True)
    generate_timetable(db, GenerateRequest(label="KPI Baseline v1", activate_if_valid=True), workspace="demo")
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


def test_smart_import_diff_and_calendar_sheet_commit(c_client):
    client, _ = c_client
    wb = openpyxl.Workbook()
    ws_r = wb.active
    ws_r.title = "Rooms"
    ws_r.append(["room_code", "name", "building", "floor", "capacity", "room_type"])
    ws_r.append(["RM-A101", "Lecture Hall A-101 Updated", "Academic Block A", 1, 72, "classroom"])
    ws_r.append(["RM-NEW-99", "Smart Studio 99", "Academic Block A", 2, 60, "classroom"])
    ws_r.append(["", "Bad Room", "Academic Block A", 1, "not_a_number", "classroom"])

    ws_cal = wb.create_sheet("CalendarEvents")
    ws_cal.append(["title", "category", "start_date", "end_date", "blocks_regular_classes", "notes"])
    ws_cal.append(["Annual Sports Meet", "cultural_event", "2027-02-12", "2027-02-12", "false", "Imported via multi-sheet"])

    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    raw = buf.getvalue()

    diff_res = client.post(
        "/api/imports/diff-preview?workspace=demo",
        files={"file": ("smart_diff.xlsx", raw, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert diff_res.status_code == 200, diff_res.text
    diff = diff_res.json()
    assert diff["summary"]["updated"] >= 1
    assert diff["summary"]["new"] >= 2
    assert diff["summary"]["conflict"] >= 1


def test_derive_sessions_missing_report_and_seven_kpis(c_client):
    client, SessionLocal = c_client

    # Add an incomplete course missing faculty & batches -> must report honestly without inventing defaults
    db = SessionLocal()
    try:
        db.add(
            Course(
                course_code="ORPHAN-901",
                name="Unassigned Seminar",
                department="CSE",
                weekly_hours=2,
                required_room_type="classroom",
                workspace="demo",
                is_synthetic=True,
            )
        )
        db.commit()
    finally:
        db.close()

    der = client.post("/api/courses/derive-sessions?workspace=demo").json()
    assert der["synced_sessions_count"] > 0
    missing_codes = [m["course_code"] for m in der["missing_requirements"]]
    assert "ORPHAN-901" in missing_codes

    # Verify 7 KPIs + snapshot history honesty (<2 snapshots -> False, then after 2nd run -> True)
    u1 = client.get("/api/analytics/utilization?workspace=demo").json()
    assert "kpis" in u1
    for key in (
        "unresolved_conflicts",
        "classroom_utilization_pct",
        "lab_utilization_pct",
        "building_utilization",
        "seat_utilization_pct",
        "runtime_ms",
        "queue_wait_ms",
        "allocation_efficiency_pct",
        "hard_constraints_satisfied",
    ):
        assert key in u1["kpis"]
    assert u1["has_sufficient_snapshot_history"] is False

    # Trigger 2nd real solve -> genuine history becomes sufficient (>= 2)
    g2 = client.post("/api/scheduler/generate?workspace=demo", json={"label": "KPI Snapshot v2", "activate_if_valid": True})
    assert g2.status_code == 200
    u2 = client.get("/api/analytics/utilization?workspace=demo").json()
    assert u2["has_sufficient_snapshot_history"] is True
    assert len(u2["snapshot_history"]) >= 2
