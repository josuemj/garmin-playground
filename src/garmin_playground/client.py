"""Cliente mínimo de Garmin Connect (endpoints internos) con Bearer token."""
from __future__ import annotations

import random
import time
from datetime import date, timedelta
from typing import Any, Iterator

import requests

PAGE = 99  # default/max documentado de la Personal API


class GarminError(RuntimeError):
    pass


class GarminHTTPError(GarminError):
    """Error HTTP puntual (4xx/5xx no reintentable) de una petición concreta."""


class RateLimited(GarminError):
    """Garmin sigue respondiendo 429/5xx tras todos los reintentos."""


class GarminClient:
    def __init__(self, token: str, base: str = "https://personal.connectapi.garmin.com",
                 session: requests.Session | None = None,
                 delay: tuple[float, float] = (3.0, 5.0)):
        self.base = base.rstrip("/")
        self.delay = delay  # pausa aleatoria (min, max) en segundos entre llamadas
        self._last = 0.0
        self.s = session or requests.Session()
        self.s.headers.update({
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        })

    def _throttle(self) -> None:
        wait = random.uniform(*self.delay) - (time.monotonic() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.monotonic()

    def _get(self, path: str, params: dict | None = None, retries: int = 5, raw: bool = False) -> Any:
        url = f"{self.base}{path}"
        for attempt in range(retries):
            self._throttle()
            r = self.s.get(url, params=params, timeout=60,
                           headers={"Accept": "*/*"} if raw else None)
            if r.status_code == 429 or r.status_code >= 500:
                ra = r.headers.get("Retry-After", "")
                time.sleep(float(ra) if ra.isdigit() else min(5 * 3 ** attempt, 300))
                continue
            if r.status_code in (401, 403):
                raise GarminError(
                    f"{r.status_code}: token inválido/expirado o bloqueado. Renueva GARMIN_BEARER_TOKEN.")
            if r.status_code == 404:
                return None
            if not r.ok:
                raise GarminHTTPError(f"HTTP {r.status_code} en {path}: {r.text[:300]!r}")
            if raw:
                return r.content
            try:
                return r.json()
            except ValueError:
                raise GarminError(
                    f"Respuesta no-JSON en {path} (HTTP {r.status_code}): {r.text[:300]!r}")
        raise RateLimited(f"Garmin limita las peticiones ({path}). Espera unos minutos y reintenta.")

    def iter_activities(self, start: date, end: date) -> Iterator[dict]:
        offset = 0
        while True:
            page = self._get("/activitylist-service/activities/search/activities", {
                "start": offset, "limit": PAGE,
                "startDate": start.isoformat(), "endDate": end.isoformat(),
                "sortOrder": "asc",
            }) or []
            yield from page
            if len(page) < PAGE:
                return
            offset += PAGE

    def activity_details(self, activity_id: int) -> dict | None:
        """Resumen + metadata + splits resumidos (JSON)."""
        return self._get(f"/activity-service/activity/{activity_id}")

    def download_fit(self, activity_id: int) -> bytes | None:
        """Archivo original (zip con .fit): contiene las series de FC, ritmo, altitud, GPS."""
        return self._get(f"/download-service/files/activity/{activity_id}", raw=True)

    def heart_rate_zones(self) -> list | None:
        """Zonas de FC configuradas en el reloj (pisos por zona y FC máx. usada)."""
        return self._get("/biometric-service/heartRateZones/v2")

    def weight(self, start: date, end: date) -> list | None:
        """Entradas de peso; la API limita a 364 días por llamada."""
        out: list = []
        cur = start
        while cur <= end:
            stop = min(cur + timedelta(days=363), end)
            chunk = self._get(f"/weight-service/weight/all/{cur.isoformat()}/{stop.isoformat()}")
            if chunk:
                out.extend(chunk)
            cur = stop + timedelta(days=1)
        return out
