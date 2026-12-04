"""Configuración: rutas y variables de entorno (soporta .env simple)."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("GARMIN_DATA_DIR", ROOT / "data"))
REPORTS_DIR = Path(os.environ.get("GARMIN_REPORTS_DIR", ROOT / "reports"))


def load_dotenv(path: Path = ROOT / ".env") -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip("'\""))


def get_token() -> str:
    load_dotenv()
    token = os.environ.get("GARMIN_BEARER_TOKEN", "").strip()
    if not token:
        raise SystemExit("Falta GARMIN_BEARER_TOKEN (ver .env.example)")
    return token.removeprefix("Bearer ").strip()


def get_api_base() -> str:
    load_dotenv()
    return os.environ.get("GARMIN_API_BASE", "https://connectapi.garmin.com")
