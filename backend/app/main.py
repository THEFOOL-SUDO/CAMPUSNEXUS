from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import ensure_default_accounts
from app.config import get_settings
from app.database import SessionLocal, engine
from app.migrations import run_safe_migrations
from app.routers import (
    auth,
    calendar,
    campus,
    guided_demo,
    imports,
    intelligence,
    jobs,
    leaves,
    multimodal_imports,
    notifications,
    scheduler,
    student_reports,
    studio,
    syllabus,
    sync_and_notify,
    workspaces,
)
from app.seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    run_safe_migrations(engine)
    db = SessionLocal()
    try:
        seed_database(db, force=False)
        ensure_default_accounts(db)
        db.commit()
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="CAMPUSNEXUS API",
        description="The Intelligent Campus Operating System — PS06 Dynamic Scheduling & Resource Optimization",
        version=settings.VERSION,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(notifications.router)
    app.include_router(campus.router)
    app.include_router(scheduler.router)
    app.include_router(studio.router)
    app.include_router(calendar.router)
    app.include_router(intelligence.router)
    app.include_router(jobs.router)
    app.include_router(workspaces.router)
    app.include_router(imports.router)
    app.include_router(syllabus.router)
    app.include_router(leaves.router)
    app.include_router(multimodal_imports.router)
    app.include_router(student_reports.router)
    app.include_router(sync_and_notify.router)
    app.include_router(guided_demo.router)
    return app


app = create_app()
