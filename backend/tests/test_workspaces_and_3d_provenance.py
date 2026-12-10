import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import create_app
from app.migrations import run_safe_migrations
from app.models import Building, Room
from app.seed import seed_database


@pytest.fixture()
def ws_client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    eng = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    run_safe_migrations(eng)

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


def test_workspace_isolation_and_demo_reset_safety(ws_client):
    client, _ = ws_client

    # Demo workspace has synthetic dataset; Real workspace starts completely empty
    ws_summary = client.get("/api/workspaces").json()["workspaces"]
    demo_ws = next(w for w in ws_summary if w["workspace"] == "demo")
    real_ws = next(w for w in ws_summary if w["workspace"] == "real")
    assert demo_ws["classrooms"] == 24
    assert demo_ws["laboratories"] == 6
    assert demo_ws["is_synthetic"] is True
    assert real_ws["classrooms"] == 0
    assert real_ws["laboratories"] == 0
    assert real_ws["is_synthetic"] is False

    # Unauthenticated write to workspace=real is rejected with 401
    unauth = client.post(
        "/api/rooms?workspace=real",
        json={
            "room_code": "RMKCET-CSE-101",
            "name": "RMKCET CSE Seminar Room",
            "building": "RMKCET Main Block",
            "floor": 1,
            "capacity": 60,
            "room_type": "classroom",
            "equipment_names": ["Projector"],
        },
    )
    assert unauth.status_code == 401

    # Authenticate Real Institution Admin and create room strictly inside workspace=real
    admin_pass = os.environ.get("CAMPUSNEXUS_ADMIN_PASS", "RMKCET#Campus2026")
    tok = client.post("/api/auth/login", json={"username": "rmkcet_admin", "password": admin_pass}).json()["access_token"]
    rm = client.post(
        "/api/rooms?workspace=real",
        headers={"Authorization": f"Bearer {tok}"},
        json={
            "room_code": "RMKCET-CSE-101",
            "name": "RMKCET CSE Seminar Room",
            "building": "RMKCET Main Block",
            "floor": 1,
            "capacity": 60,
            "room_type": "classroom",
            "equipment_names": ["Projector"],
        },
    )
    assert rm.status_code == 201

    # Real room does NOT appear in demo workspace
    demo_rooms = client.get("/api/rooms?workspace=demo").json()
    real_rooms = client.get("/api/rooms?workspace=real").json()
    assert not any(r["room_code"] == "RMKCET-CSE-101" for r in demo_rooms)
    assert len(real_rooms) == 1
    assert real_rooms[0]["is_synthetic"] is False

    # Mark demo room offline, then run Demo Reset -> Real workspace record remains untouched
    first_demo_id = demo_rooms[0]["id"]
    client.put(f"/api/rooms/{first_demo_id}", json={"is_available": False, "unavailable_reason": "Demo maintenance"})
    reset_res = client.post("/api/workspaces/demo/reset").json()
    assert reset_res["reset"] is True
    assert reset_res["real_workspace_untouched"] is True

    real_rooms_after = client.get("/api/rooms?workspace=real").json()
    assert len(real_rooms_after) == 1
    assert real_rooms_after[0]["room_code"] == "RMKCET-CSE-101"

    # Invalid workspace rejected with 400
    bad = client.get("/api/rooms?workspace=invalid")
    assert bad.status_code == 400


def test_3d_digital_twin_provenance_and_campus_editor(ws_client):
    client, _ = ws_client

    twin = client.get("/api/digital-twin?day=0&period=1").json()
    assert twin["workspace"] == "demo"
    assert "estimated" in twin["geometry_notice"].lower()
    assert len(twin["buildings"]) == 3
    assert len(twin["campus_zones"]) >= 6
    for b in twin["buildings"]:
        assert b["source"] == "estimated"
        assert b["footprint_w"] > 0
        assert b["footprint_d"] > 0

    # Edit a building's 3D schematic geometry & provenance via Campus Editor API
    b0 = twin["buildings"][0]
    upd = client.put(
        f"/api/digital-twin/buildings/{b0['id']}",
        json={
            "footprint_w": 28.0,
            "schematic_floors": 4,
            "roof_type": "terracotta_hip",
            "source": "verified",
            "source_ref": "https://www.rmkcet.ac.in/",
            "source_date": "2026-12-09",
        },
    )
    assert upd.status_code == 200
    assert upd.json()["source"] == "verified"

    # Create a new schematic building in real workspace (authenticated)
    admin_pass = os.environ.get("CAMPUSNEXUS_ADMIN_PASS", "RMKCET#Campus2026")
    tok = client.post("/api/auth/login", json={"username": "rmkcet_admin", "password": admin_pass}).json()["access_token"]
    new_bld = client.post(
        "/api/digital-twin/buildings?workspace=real",
        headers={"Authorization": f"Bearer {tok}"},
        json={
            "code": "RMKCET-BLK1",
            "name": "RMKCET Academic Block",
            "short_name": "Main Block",
            "site_x": 0,
            "site_z": 0.0,
            "footprint_w": 26.0,
            "footprint_d": 12.0,
            "schematic_floors": 3,
            "source": "uploaded",
            "source_ref": "campus-survey.csv",
            "source_date": "2026-12-09",
        },
    )
    assert new_bld.status_code == 201
    real_twin = client.get("/api/digital-twin?workspace=real").json()
    assert len(real_twin["buildings"]) == 1
    assert real_twin["buildings"][0]["source"] == "uploaded"
