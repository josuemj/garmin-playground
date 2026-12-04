"""Cliente mínimo de Garmin Connect (endpoints internos) con Bearer token."""
from __future__ import annotations

import random
import time
from datetime import date
from typing import Any, Iterator

import requests

PAGE = 100


class GarminError(RuntimeError):
    pass


class RateLimited(GarminError):
    """Garmin sigue respondiendo 429/5xx tras todos los reintentos."""


class GarminClient:
    def __init__(self, token: str, base: str = "https://connectapi.garmin.com",
                 session: requests.Session | None = None, min_interval: float = 1.0):
        self.base = base.rstrip("/")
        self.min_interval = min_interval
        self._last = 0.0
        self.s = session or requests.Session()
        self.s.headers.update({
            "Authorization": f"Bearer {token}",
            "User-Agent": "GCM-iOS-5.7.2.1",
            "Accept": "application/json",
            "NK": "NT",
        })

    def _throttle(self) -> None:
        wait = self.min_interval + random.uniform(0, self.min_interval * 0.5) - (time.monotonic() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.monotonic()

    def _get(self, path: str, params: dict | None = None, retries: int = 5) -> Any:
        url = f"{self.base}{path}"
        for attempt in range(retries):
            self._throttle()
            r = self.s.get(url, params=params, timeout=60)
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
                raise GarminError(f"HTTP {r.status_code} en {path}: {r.text[:300]!r}")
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
            }) or []
            yield from page
            if len(page) < PAGE:
                return
            offset += PAGE

    def activity_details(self, activity_id: int) -> dict | None:
        return self._get(f"/activity-service/activity/{activity_id}/details",
                         {"maxChartSize": 2000, "maxPolylineSize": 4000})

    def activity_splits(self, activity_id: int) -> dict | None:
        return self._get(f"/activity-service/activity/{activity_id}/splits")

    def weight(self, start: date, end: date) -> dict | None:
        return self._get("/weight-service/weight/dateRange",
                         {"startDate": start.isoformat(), "endDate": end.isoformat()})
