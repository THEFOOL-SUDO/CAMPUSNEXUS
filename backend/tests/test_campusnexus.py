import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import create_app
from app.models import Allocation, Room, Session, TimetableVersion
from app.schemas import GenerateRequest
from app.seed import seed_database
from app.services.timetable_service import generate_timetable
from app.solver.validator import validate_allocations


@pytest.fixture()
def test_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_url = f"sqlite:///{db_path}"
    eng = create_engine(test_url, connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    Base.metadata.create_all(bind=eng)

    db = TestingSessionLocal()
    seed_database(db, force=True)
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


def test_seed_counts_and_health(test_client):
    client, _ = test_client
    r = client.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"
    assert data["dataset_meta"]["is_synthetic"] is True

    dash = client.get("/api/dashboard").json()
    assert dash["metrics"]["total_classrooms"] == 24
    assert dash["metrics"]["total_labs"] == 6
    assert dash["metrics"]["total_faculty"] == 42
    assert dash["metrics"]["total_batches"] == 12
    assert len(client.get("/api/courses").json()) == 20


def test_validator_catches_all_hard_constraints(test_client):
    client, SessionMaker = test_client
    db = SessionMaker()
    try:
        # Generate valid baseline first
        v = generate_timetable(db, GenerateRequest(label="Baseline", activate_if_valid=True))
        assert v["validation_passed"] is True
        assert v["hard_violations"] == 0

        allocs = [
            {"session_id": a["session_id"], "room_id": a["room_id"], "day": a["day"], "period": a["period"]}
            for a in v["allocations"]
        ]

        # 1. Room collision: force alloc[1] into alloc[0]'s room/day/period
        bad_room_col = [dict(x) for x in allocs]
        bad_room_col[1]["room_id"] = bad_room_col[0]["room_id"]
        bad_room_col[1]["day"] = bad_room_col[0]["day"]
        bad_room_col[1]["period"] = bad_room_col[0]["period"]
        res = validate_allocations(db, bad_room_col)
        assert not res.passed
        assert any("Room collision" in e for e in res.errors)

        # 2. Missing mandatory session
        res_missing = validate_allocations(db, allocs[:-1])
        assert not res_missing.passed
        assert any("Unallocated mandatory session" in e for e in res_missing.errors)

        # 3. Lab equipment / room type violation: put a lab session in a regular classroom
        lab_ses = db.query(Session).filter(Session.is_lab == True).first()  # noqa: E712
        classroom = db.query(Room).filter(Room.room_type == "classroom").first()
        bad_type = [dict(x) for x in allocs]
        for item in bad_type:
            if item["session_id"] == lab_ses.id:
                item["room_id"] = classroom.id
                break
        res_type = validate_allocations(db, bad_type)
        assert not res_type.passed
        assert any("Room type violation" in e or "Equipment missing" in e for e in res_type.errors)

        # 4. Capacity violation: shrink room capacity temporarily in memory/DB
        small_room = db.query(Room).filter(Room.room_type == "classroom").first()
        orig_cap = small_room.capacity
        small_room.capacity = 10
        db.flush()
        bad_cap = [dict(x) for x in allocs]
        bad_cap[0]["room_id"] = small_room.id
        res_cap = validate_allocations(db, bad_cap)
        assert not res_cap.passed
        assert any("Capacity violation" in e for e in res_cap.errors)
        small_room.capacity = orig_cap
        db.rollback()
    finally:
        db.close()


def test_generate_timetable_and_emergency_reschedule_cse_lab01(test_client):
    client, _ = test_client
    # Step 1: Generate initial timetable
    gen_res = client.post("/api/scheduler/generate", json={"label": "Initial v1", "activate_if_valid": True})
    assert gen_res.status_code == 200
    v1 = gen_res.json()
    assert v1["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert v1["validation_passed"] is True
    assert v1["hard_violations"] == 0
    assert v1["allocated_count"] > 100
    assert v1["unallocated_count"] == 0

    # Step 2: Trigger CSE Lab 01 maintenance disruption
    rooms = client.get("/api/rooms").json()
    cse_lab_01 = next(r for r in rooms if r["room_code"] == "LAB-CSE01")
    dis_res = client.post(
        "/api/disruptions",
        json={
            "disruption_type": "laboratory_unavailable",
            "resource_type": "room",
            "resource_id": cse_lab_01["id"],
            "reason": "Scheduled PDU & HVAC maintenance",
            "severity": "critical",
            "start_day": 0,
            "end_day": 4,
            "affected_periods": [1, 2, 3, 4, 5, 6, 7, 8],
        },
    )
    assert dis_res.status_code == 201
    dis = dis_res.json()
    assert dis["affected_sessions_count"] >= 1

    # Step 3: Execute Emergency Rescheduling (draft first for before/after approval)
    resch = client.post("/api/scheduler/reschedule", json={"disruption_id": dis["id"], "auto_approve": False})
    assert resch.status_code == 200
    rdata = resch.json()
    assert rdata["success"] is True
    assert rdata["proposed_version"]["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert rdata["proposed_version"]["validation_passed"] is True
    assert rdata["proposed_version"]["hard_violations"] == 0
    assert rdata["changed_count"] >= dis["affected_sessions_count"]
    # Minimum-disruption check: majority of sessions preserved untouched!
    assert rdata["preserved_count"] > rdata["changed_count"] * 5

    # Ensure CSE Lab 01 does not appear in proposed allocations
    for alloc in rdata["proposed_version"]["allocations"]:
        assert alloc["room_id"] != cse_lab_01["id"]

    # Step 4: Approve proposed version
    app_res = client.post(
        "/api/scheduler/approve",
        json={"version_id": rdata["proposed_version"]["id"], "disruption_id": dis["id"]},
    )
    assert app_res.status_code == 200
    assert app_res.json()["is_active"] is True

    # Step 5: Rollback back to v1
    rb_res = client.post(
        "/api/scheduler/rollback",
        json={"target_version_id": v1["id"], "reason": "Test rollback verification"},
    )
    assert rb_res.status_code == 200
    assert rb_res.json()["version_number"] == v1["version_number"]


def test_infeasible_scenario_preserves_active_timetable(test_client):
    client, _ = test_client
    v1 = client.post("/api/scheduler/generate", json={"label": "Baseline", "activate_if_valid": True}).json()
    assert v1["is_active"] is True

    scen = client.post("/api/scheduler/demo-scenario", json={"scenario": "infeasible_scenario"}).json()
    res = scen["reschedule_result"]
    assert res["success"] is False
    assert res["active_preserved"] is True
    assert res["proposed_version"]["solver_status"] == "INFEASIBLE"
    assert res["proposed_version"]["is_active"] is False
    assert len(res["proposed_version"]["explanation"]["infeasibility_reasons"]) >= 1

    # Active timetable MUST still be v1!
    curr = client.get("/api/scheduler/current").json()
    assert curr["active"] is True
    assert curr["version"]["id"] == v1["id"]

    # Reset restores availability
    client.post("/api/scheduler/demo-scenario", json={"scenario": "reset"})


def test_crud_analytics_copilot_and_reports(test_client):
    client, _ = test_client
    client.post("/api/scheduler/generate", json={"label": "Analytics Baseline", "activate_if_valid": True})

    # CRUD: Create & delete a custom room
    rm = client.post(
        "/api/rooms",
        json={
            "room_code": "RM-TEST01",
            "name": "Test Seminar Room",
            "building": "Academic Block A",
            "floor": 3,
            "capacity": 80,
            "room_type": "seminar_hall",
            "equipment_names": ["Projector", "Audio System"],
        },
    )
    assert rm.status_code == 201
    rm_id = rm.json()["id"]
    assert client.put(f"/api/rooms/{rm_id}", json={"capacity": 90}).json()["capacity"] == 90
    assert client.delete(f"/api/rooms/{rm_id}").status_code == 200

    # Analytics
    util = client.get("/api/analytics/utilization").json()
    assert util["has_active_timetable"] is True
    assert util["summary"]["classroom_utilization_pct"] > 0
    assert util["forecast"]["is_forecast"] is True

    wl = client.get("/api/analytics/workload").json()
    assert wl["has_active_timetable"] is True
    assert wl["peak_faculty_hours"] > 0

    # Copilot
    for prompt in [
        "Which classrooms are available tomorrow?",
        "Find an available computer laboratory.",
        "Show faculty with the highest workload.",
        "Which rooms are underutilized?",
        "Suggest improvements to the current timetable.",
    ]:
        c_res = client.post("/api/copilot/chat", json={"message": prompt})
        assert c_res.status_code == 200
        cdata = c_res.json()
        assert cdata["mode"] == "deterministic_fallback"
        assert len(cdata["reply"]) > 20

    # Reports PDF & CSV
    pdf = client.get("/api/reports/export?report_type=weekly_timetable&format=pdf")
    assert pdf.status_code == 200
    assert pdf.content[:4] == b"%PDF"

    csv_resp = client.get("/api/reports/export?report_type=faculty_workload&format=csv")
    assert csv_resp.status_code == 200
    assert "Faculty Name" in csv_resp.text


def test_full_15_step_demo_and_availability_constraints(test_client):
    client, _ = test_client
    # 1-2. Dashboard check
    dash0 = client.get("/api/dashboard").json()
    assert dash0["metrics"]["total_classrooms"] == 24
    assert dash0["metrics"]["total_labs"] == 6

    # 3-4. Generate initial timetable & verify solver status + validation
    v1 = client.post("/api/scheduler/generate", json={"label": "Demo Baseline v1", "activate_if_valid": True}).json()
    assert v1["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert v1["validation_passed"] is True
    assert v1["hard_violations"] == 0

    # 5-7. Select CSE Lab 01, mark unavailable via demo scenario, identify affected sessions
    scen = client.post("/api/scheduler/demo-scenario", json={"scenario": "cse_lab_maintenance"}).json()
    dis = scen["disruption"]
    assert "CSE Lab 01" in dis["resource_label"]
    assert dis["affected_sessions_count"] >= 1

    # 8-11. Execute emergency rescheduling, verify before/after, zero hard violations, and approve
    resch = client.post("/api/scheduler/reschedule", json={"disruption_id": dis["id"], "auto_approve": False}).json()
    assert resch["success"] is True
    assert resch["changed_count"] >= 1
    assert resch["proposed_version"]["hard_violations"] == 0
    assert len(resch["before_affected"]) == dis["affected_sessions_count"]
    assert len(resch["after_changed"]) == resch["changed_count"]

    approved = client.post(
        "/api/scheduler/approve",
        json={"version_id": resch["proposed_version"]["id"], "disruption_id": dis["id"]},
    ).json()
    assert approved["is_active"] is True

    # 12. Copilot explains emergency rescheduling result
    cop = client.post("/api/copilot/chat", json={"message": "Explain the emergency rescheduling result."}).json()
    assert "CSE Lab 01" in cop["reply"] or "moved from" in cop["reply"]

    # 13-14. Updated utilization & audit history
    util = client.get("/api/analytics/utilization").json()
    assert util["summary"]["available_labs"] == 5
    logs = client.get("/api/audit-logs").json()
    actions = {l["action"] for l in logs}
    assert "GENERATE_TIMETABLE" in actions
    assert "CREATE_DISRUPTION" in actions
    assert "EMERGENCY_RESCHEDULE" in actions
    assert "ACTIVATE_VERSION" in actions

    # 15. Infeasible scenario with truthful explanation & active timetable preservation
    inf = client.post("/api/scheduler/demo-scenario", json={"scenario": "infeasible_scenario"}).json()
    assert inf["reschedule_result"]["success"] is False
    assert inf["reschedule_result"]["proposed_version"]["solver_status"] == "INFEASIBLE"
    assert client.get("/api/scheduler/current").json()["version"]["id"] == approved["id"]

    # Faculty availability slot update + validation check
    fac = client.get("/api/faculty").json()[0]
    av_res = client.put(
        "/api/availability",
        json={
            "slots": [
                {"resource_type": "faculty", "resource_id": fac["id"], "day": 0, "period": 1, "is_available": False, "reason": "Test block"}
            ]
        },
    )
    assert av_res.status_code == 200


def test_digital_twin_occupancy_and_disruptions(test_client):
    client, _ = test_client
    v1 = client.post("/api/scheduler/generate", json={"label": "DT Baseline", "activate_if_valid": True}).json()
    assert v1["allocated_count"] > 0

    # Pick an occupied allocation from v1
    sample_alloc = v1["allocations"][0]
    day = sample_alloc["day"]
    period = sample_alloc["period"]
    room_id = sample_alloc["room_id"]

    twin = client.get(f"/api/digital-twin?day={day}&period={period}").json()
    assert len(twin["buildings"]) >= 3
    target_room = next(r for r in twin["rooms"] if r["id"] == room_id)
    assert target_room["status"] == "occupied"
    assert target_room["current_allocation"]["course_code"] == sample_alloc["course_code"]

    # Mark that room unavailable via disruption and verify Digital Twin reflects "unavailable"
    client.post(
        "/api/disruptions",
        json={
            "disruption_type": "maintenance",
            "resource_type": "room",
            "resource_id": room_id,
            "reason": "Digital Twin status test outage",
            "severity": "high",
            "start_day": day,
            "end_day": day,
            "affected_periods": [period],
        },
    )
    twin_after = client.get(f"/api/digital-twin?day={day}&period={period}").json()
    target_after = next(r for r in twin_after["rooms"] if r["id"] == room_id)
    assert target_after["status"] == "unavailable"
    assert "Digital Twin status test outage" in (target_after["unavailable_reason"] or "")

