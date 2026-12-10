import os
from functools import lru_cache
from pathlib import Path
from typing import List


def _load_env_files() -> None:
    """Load key=value pairs from .env files into os.environ (skipped during pytest unless explicitly set)."""
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    base_dir = Path(__file__).resolve().parent.parent
    for env_path in (base_dir / ".env", base_dir.parent / ".env"):
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


_load_env_files()


class Settings:
    """Server-side configuration for CAMPUSNEXUS."""

    APP_NAME: str = "CAMPUSNEXUS"
    TAGLINE: str = "The Intelligent Campus Operating System"
    VERSION: str = "1.1.0"
    ENV: str = os.getenv("CAMPUSNEXUS_ENV", "development")

    BASE_DIR: Path = Path(__file__).resolve().parent.parent
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{BASE_DIR / 'campusnexus.db'}",
    )
    REPORT_OUTPUT_DIR: Path = Path(
        os.getenv("REPORT_OUTPUT_DIR", str(BASE_DIR / "generated_reports"))
    )
    SOLVER_TIMEOUT_SECONDS: int = int(os.getenv("SOLVER_TIMEOUT_SECONDS", "15"))

    # Redis & Celery configuration (Redis is transient broker; SQLite is persistent truth)
    CELERY_BROKER_URL: str = os.getenv("CELERY_BROKER_URL", "redis://127.0.0.1:6390/0")
    CELERY_RESULT_BACKEND: str = os.getenv("CELERY_RESULT_BACKEND", "redis://127.0.0.1:6390/1")
    CELERY_WORKER_CONCURRENCY: int = int(os.getenv("CELERY_WORKER_CONCURRENCY", "2"))
    CELERY_TASK_SOFT_TIME_LIMIT: int = int(os.getenv("CELERY_TASK_SOFT_TIME_LIMIT", "60"))
    CELERY_TASK_TIME_LIMIT: int = int(os.getenv("CELERY_TASK_TIME_LIMIT", "90"))

    # Server-side only Gemini credentials
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()

    @property
    def cors_origins(self) -> List[str]:
        raw = os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:5175",
        )
        return [o.strip() for o in raw.split(",") if o.strip()]

    @property
    def gemini_configured(self) -> bool:
        return bool(self.GEMINI_API_KEY)


@lru_cache
def get_settings() -> Settings:
    return Settings()
