import os
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import create_app
from app.models import OptimizationMetricSnapshot, TimetableVersion
from app.schemas import GenerateRequest
from app.seed import seed_database
from app.services.timetable_service import generate_timetable


@pytest.fixture()
def studio_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_url = f"sqlite:///{db_path}"
    eng = create_engine(test_url, connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    Base.metadata.create_all(bind=eng)

    db = TestingSessionLocal()
    seed_database(db, force=True)
    generate_timetable(db, GenerateRequest(label="Studio Baseline v1", activate_if_valid=True), workspace="demo")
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


def test_coordinator_rbac_draft_vs_admin_publish(studio_client):
    client, SessionLocal = studio_client

    # Login as Demo Department Coordinator (CSE)
    coord_res = client.post("/api/auth/demo-login", json={"role": "department_coordinator"})
    assert coord_res.status_code == 200, coord_res.text
    coord_tok = coord_res.json()["access_token"]
    coord_hdr = {"Authorization": f"Bearer {coord_tok}"}

    me_res = client.get("/api/auth/me", headers=coord_hdr)
    assert me_res.status_code == 200
    assert me_res.json()["role"] == "department_coordinator"
    assert me_res.json()["capabilities"]["can_edit_studio_draft"] is True
    assert me_res.json()["capabilities"]["can_publish_timetable"] is False

    # Create draft from active v1
    draft_res = client.post("/api/studio/drafts", json={"name": "CSE Studio Proposal"}, headers=coord_hdr)
    assert draft_res.status_code == 200, draft_res.text
    draft = draft_res.json()
    allocs = draft["allocations"]
    assert len(allocs) > 0

    # Coordinator evaluates moving an ECE session -> blocked by department scope!
    non_cse = next((a for a in allocs if a["department"] and a["department"] != "CSE"), None)
    assert non_cse is not None
    ev_other = client.post(
        "/api/studio/evaluate-move",
        json={
            "allocations": allocs,
            "session_id": non_cse["session_id"],
            "target_room_id": non_cse["room_id"],
            "target_day": (non_cse["day"] + 1) % 5,
            "target_period": non_cse["period"],
        },
        headers=coord_hdr,
    )
    assert ev_other.status_code == 200
    assert ev_other.json()["status"] == "conflict"
    assert any("Department scope restricted" in c for c in ev_other.json()["conflicts"])

    # Coordinator CANNOT modify non-CSE allocation on PUT /drafts/{uuid} -> 403
    mutated_non_cse = [
        {**a, "day": (a["day"] + 1) % 5} if a["session_id"] == non_cse["session_id"] else a
        for a in allocs
    ]
    put_denied = client.put(
        f"/api/studio/drafts/{draft['draft_uuid']}",
        json={"allocations": mutated_non_cse},
        headers=coord_hdr,
    )
    assert put_denied.status_code == 403

    # Coordinator CANNOT publish draft -> 403
    pub_denied = client.post(f"/api/studio/drafts/{draft['draft_uuid']}/publish", headers=coord_hdr)
    assert pub_denied.status_code == 403

    # Campus Admin CAN publish validated draft -> 200 & creates OptimizationMetricSnapshot
    admin_res = client.post("/api/auth/demo-login", json={"role": "campus_admin"})
    admin_tok = admin_res.json()["access_token"]
    admin_hdr = {"Authorization": f"Bearer {admin_tok}"}

    pub_ok = client.post(f"/api/studio/drafts/{draft['draft_uuid']}/publish", headers=admin_hdr)
    assert pub_ok.status_code == 200, pub_ok.text
    pub_data = pub_ok.json()
    assert pub_data["published"] is True

    db = SessionLocal()
    try:
        snaps = db.query(OptimizationMetricSnapshot).filter(
            OptimizationMetricSnapshot.version_id == pub_data["version_id"]
        ).all()
        assert len(snaps) == 1
        assert snaps[0].trigger_type == "studio_publish"
        assert snaps[0].hard_constraints_satisfied is True
        vers = db.query(TimetableVersion).filter(TimetableVersion.is_active == True).all()  # noqa: E712
        assert len(vers) == 1
        assert vers[0].id == pub_data["version_id"]
    finally:
        db.close()


def test_studio_conflict_alternatives_and_cpsat_repair(studio_client):
    client, _ = studio_client
    curr = client.get("/api/scheduler/current").json()
    allocs = curr["version"]["allocations"]
    first = allocs[0]
    # Find another session in the SAME slot or same faculty to force a guaranteed collision
    colliding_target = next(
        a for a in allocs if a["session_id"] != first["session_id"] and a["room_id"] == first["room_id"]
    )

    ev_conflict = client.post(
        "/api/studio/evaluate-move",
        json={
            "allocations": allocs,
            "session_id": first["session_id"],
            "target_room_id": colliding_target["room_id"],
            "target_day": colliding_target["day"],
            "target_period": colliding_target["period"],
        },
    )
    assert ev_conflict.status_code == 200
    body = ev_conflict.json()
    assert body["status"] == "conflict"
    assert body["can_apply"] is False
    assert len(body["alternatives"]) >= 1

    # CP-SAT incremental repair produces zero-violation valid allocation list
    rep_res = client.post(
        "/api/studio/repair-draft",
        json={"allocations": allocs, "focus_session_id": first["session_id"]},
    )
    assert rep_res.status_code == 200
    rep = rep_res.json()
    assert rep["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert rep["validation_passed"] is True
    assert len(rep["allocations"]) == len(allocs)
