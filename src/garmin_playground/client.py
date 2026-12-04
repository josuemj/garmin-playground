"""Cliente mínimo de Garmin Connect (endpoints internos) con Bearer token."""
from __future__ import annotations

import time
from datetime import date
from typing import Any, Iterator

import requests

PAGE = 100


class GarminError(RuntimeError):
    pass


class GarminClient:
    def __init__(self, token: str, base: str = "https://connectapi.garmin.com",
                 session: requests.Session | None = None):
        self.base = base.rstrip("/")
        self.s = session or requests.Session()
        self.s.headers.update({
            "Authorization": f"Bearer {token}",
            "User-Agent": "GCM-iOS-5.7.2.1",
            "Accept": "application/json",
            "NK": "NT",
        })

    def _get(self, path: str, params: dict | None = None, retries: int = 3) -> Any:
        url = f"{self.base}{path}"
        for attempt in range(retries):
            r = self.s.get(url, params=params, timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(2 ** attempt)
                continue
            if r.status_code in (401, 403):
                raise GarminError(
                    f"{r.status_code}: token inválido o expirado. Renueva GARMIN_BEARER_TOKEN.")
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.json()
        raise GarminError(f"Falló {path} tras {retries} intentos")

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
