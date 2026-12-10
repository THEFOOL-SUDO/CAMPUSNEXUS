import os
import tempfile
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.celery_app import celery_app
from app.config import get_settings
from app.database import Base, get_db
from app.main import create_app
from app.models import BackgroundJob, Room
from app.seed import seed_database
from app.tasks import set_task_session_factory


@pytest.fixture()
def async_test_env():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    eng = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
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

    set_task_session_factory(TestingSessionLocal)
    prev_eager = celery_app.conf.task_always_eager
    celery_app.conf.task_always_eager = True

    app = create_app()
    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as client:
        yield client, TestingSessionLocal

    celery_app.conf.task_always_eager = prev_eager
    eng.dispose()
    Path(db_path).unlink(missing_ok=True)


def test_async_timetable_generation_whatif_report_and_import(async_test_env, monkeypatch):
    client, SessionMaker = async_test_env

    # Stub apply_async to execute synchronously in eager test mode regardless of sandbox Redis access,
    # while still exercising the full FastAPI 202 -> SQLite BackgroundJob -> Celery task -> Validator pipeline!
    from app import tasks as tasks_mod

    def run_eager(task_fn):
        def _apply_async(args=None, task_id=None, **_kwargs):
            task_fn.apply(args=args, task_id=task_id)
            class _Res:
                id = task_id or "eager-id"
            return _Res()
        return _apply_async

    monkeypatch.setattr(tasks_mod.task_generate_timetable, "apply_async", run_eager(tasks_mod.task_generate_timetable))
    monkeypatch.setattr(tasks_mod.task_emergency_reschedule, "apply_async", run_eager(tasks_mod.task_emergency_reschedule))
    monkeypatch.setattr(tasks_mod.task_what_if_simulation, "apply_async", run_eager(tasks_mod.task_what_if_simulation))
    monkeypatch.setattr(tasks_mod.task_generate_report, "apply_async", run_eager(tasks_mod.task_generate_report))
    monkeypatch.setattr(tasks_mod.task_bulk_import, "apply_async", run_eager(tasks_mod.task_bulk_import))

    # 1. Async Timetable Generation -> HTTP 202 -> COMPLETED
    res = client.post(
        "/api/jobs/timetable/generate",
        json={"label": "Celery Async v1", "activate_if_valid": True, "idempotency_key": "gen-v1"},
    )
    assert res.status_code == 202
    job = res.json()
    polled = client.get(f"/api/jobs/{job['job_uuid']}").json()
    assert polled["status"] == "COMPLETED"
    assert polled["result"]["validation_passed"] is True
    assert polled["result"]["is_active"] is True
    v1_id = polled["result"]["version_id"]

    # Idempotency check returns existing job without creating duplicate
    dup = client.post(
        "/api/jobs/timetable/generate",
        json={"label": "Celery Async v1", "activate_if_valid": True, "idempotency_key": "gen-v1"},
    )
    assert dup.status_code == 202
    assert dup.json()["job_uuid"] == job["job_uuid"]

    # 2. What-If Simulation (non-destructive)
    db = SessionMaker()
    cse_lab = db.query(Room).filter(Room.room_code == "LAB-CSE01").first()
    db.close()

    sim_res = client.post(
        "/api/jobs/simulate",
        json={"title": "Sim CSE Lab 01 Offline", "room_ids": [cse_lab.id]},
    )
    assert sim_res.status_code == 202
    sim_job = client.get(f"/api/jobs/{sim_res.json()['job_uuid']}").json()
    assert sim_job["status"] == "COMPLETED"
    assert sim_job["result"]["feasible"] is True
    assert sim_job["result"]["non_destructive"] is True
    # Active version unchanged
    assert client.get("/api/scheduler/current").json()["version"]["id"] == v1_id

    # 3. Failed / Infeasible Async Job preserves active timetable
    # Mark all 3 GPU labs unavailable via disruptions, then run emergency reschedule job
    for code in ("LAB-CSE01", "LAB-CSE02", "LAB-AIDS01"):
        db = SessionMaker()
        rm = db.query(Room).filter(Room.room_code == code).first()
        db.close()
        client.post(
            "/api/disruptions",
            json={
                "disruption_type": "maintenance",
                "resource_type": "room",
                "resource_id": rm.id,
                "reason": "Test infeasible shutdown",
                "severity": "critical",
                "start_day": 0,
                "end_day": 4,
            },
        )
    fail_res = client.post("/api/jobs/timetable/reschedule", json={"auto_approve": False})
    assert fail_res.status_code == 202
    fail_job = client.get(f"/api/jobs/{fail_res.json()['job_uuid']}").json()
    assert fail_job["status"] == "FAILED"
    assert fail_job["result"]["active_preserved"] is True
    assert client.get("/api/scheduler/current").json()["version"]["id"] == v1_id

    # 4. Async Report Generation + Download
    rep_res = client.post("/api/jobs/reports", json={"report_type": "weekly_timetable", "format": "pdf"})
    assert rep_res.status_code == 202
    rep_job = client.get(f"/api/jobs/{rep_res.json()['job_uuid']}").json()
    assert rep_job["status"] == "COMPLETED"
    dl = client.get(rep_job["result"]["download_url"])
    assert dl.status_code == 200
    assert dl.content[:4] == b"%PDF"

    # 5. Bulk CSV Import (valid + invalid rollback)
    imp_ok = client.post(
        "/api/jobs/import",
        json={
            "entity_type": "rooms",
            "csv_content": "room_code,name,building,floor,capacity,room_type\nRM-BULK1,Bulk Room 1,Academic Block B,2,65,classroom\n",
        },
    )
    assert imp_ok.status_code == 202
    imp_job = client.get(f"/api/jobs/{imp_ok.json()['job_uuid']}").json()
    assert imp_job["status"] == "COMPLETED"
    assert imp_job["result"]["imported"] == 1

    imp_bad = client.post(
        "/api/jobs/import",
        json={"entity_type": "rooms", "csv_content": "wrong_col\n123\n"},
    )
    assert imp_bad.status_code == 202
    bad_job = client.get(f"/api/jobs/{imp_bad.json()['job_uuid']}").json()
    assert bad_job["status"] == "FAILED"


def test_concurrent_lock_cancel_and_broker_unavailable(async_test_env, monkeypatch):
    client, SessionMaker = async_test_env

    # Insert an already-RUNNING scheduling job to test 409 concurrent lock
    db = SessionMaker()
    db.add(
        BackgroundJob(
            job_uuid="active-lock-test",
            task_type="generate_timetable",
            status="RUNNING",
            stage="Solving",
            payload_json={},
        )
    )
    db.add(
        BackgroundJob(
            job_uuid="queued-cancel-test",
            task_type="generate_report",
            status="QUEUED",
            stage="Queued",
            payload_json={},
        )
    )
    db.commit()
    db.close()

    conflict = client.post("/api/jobs/timetable/generate", json={"label": "Blocked Concurrent"})
    assert conflict.status_code == 409

    # Cancel QUEUED job safely
    cancel_res = client.post("/api/jobs/queued-cancel-test/cancel")
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "CANCELLED"

    # Cannot cancel non-QUEUED job
    bad_cancel = client.post("/api/jobs/active-lock-test/cancel")
    assert bad_cancel.status_code == 409

    # Simulate broker failure during apply_async -> HTTP 503 + persistent FAILED job in SQLite
    from app import tasks as tasks_mod

    def broken_broker(*_args, **_kwargs):
        raise ConnectionError("Simulated Redis broker down")

    monkeypatch.setattr(tasks_mod.task_generate_report, "apply_async", broken_broker)
    broken_res = client.post("/api/jobs/reports", json={"report_type": "weekly_timetable", "format": "csv"})
    assert broken_res.status_code == 503
    db = SessionMaker()
    failed_jobs = db.query(BackgroundJob).filter(BackgroundJob.status == "FAILED").all()
    assert any("Redis message broker unavailable" in (j.error_message or "") for j in failed_jobs)
    db.close()
