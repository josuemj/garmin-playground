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


def exchange_api_key(api_key: str, base: str | None = None) -> str:
    """Cambia la API key personal por un access token (dura 24 h)."""
    import requests
    base = base or get_api_base()
    r = requests.post(f"{base}/personalapitoken-service/personal-api/personal-api-key/token",
                      headers={"Authorization": f"ApiKey {api_key}"}, timeout=30)
    if not r.ok:
        raise SystemExit(f"No se pudo renovar el token (HTTP {r.status_code}). "
                         "Revisa GARMIN_API_KEY: puede estar vencida o revocada.")
    try:
        body = r.json()
        tok = body if isinstance(body, str) else (body.get("access_token") or body.get("token") or "")
    except ValueError:
        tok = r.text
    tok = tok.strip().strip('"')
    if not tok:
        raise SystemExit("La respuesta del token vino vacía.")
    return tok


def get_token() -> str:
    """Prefiere GARMIN_API_KEY (renueva solo); si no, GARMIN_BEARER_TOKEN."""
    load_dotenv()
    key = os.environ.get("GARMIN_API_KEY", "").strip().removeprefix("ApiKey ").strip()
    if key:
        return exchange_api_key(key)
    token = os.environ.get("GARMIN_BEARER_TOKEN", "").strip()
    if not token:
        raise SystemExit("Falta GARMIN_API_KEY o GARMIN_BEARER_TOKEN (ver .env.example)")
    return token.removeprefix("Bearer ").strip()


def get_api_base() -> str:
    load_dotenv()
    return os.environ.get("GARMIN_API_BASE", "https://personal.connectapi.garmin.com")


DB_PATH = Path(os.environ.get("GARMIN_DB_PATH", DATA_DIR / "garmin.db"))
# El coach guarda chats, metas y planes aparte: `garmin rebuild-db` borra garmin.db pero NUNCA esta.
COACH_DB_PATH = Path(os.environ.get("GARMIN_COACH_DB_PATH", DATA_DIR / "coach.db"))
COACH_UPLOADS_DIR = Path(os.environ.get("GARMIN_COACH_UPLOADS_DIR", DATA_DIR / "coach_uploads"))  # adjuntos del chat (GPX, imágenes)
