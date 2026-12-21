"""Job de sync en segundo plano: exportador incremental → DB. Un solo job a la vez."""
from __future__ import annotations

import threading
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from typing import Callable

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from .. import config
from ..export import export_range, export_weight
from ..ingest import sync_db
from ..models import Activity
from ..store import Store

DEFAULT_START = date(2025, 1, 1)


@dataclass
class SyncStatus:
    state: str = "idle"  # idle | running | done | error
    message: str = ""
    new: int = 0
    error: str | None = None


def default_client():
    from ..client import GarminClient
    return GarminClient(config.get_token(), config.get_api_base())


class SyncJob:
    def __init__(self, sessions: sessionmaker[Session], store: Store,
                 client_factory: Callable = default_client):
        self.sessions, self.store, self.client_factory = sessions, store, client_factory
        self.status = SyncStatus()
        self._lock = threading.Lock()

    def start(self, wait: bool = False) -> bool:
        with self._lock:
            if self.status.state == "running":
                return False
            self.status = SyncStatus(state="running", message="Iniciando…")
        t = threading.Thread(target=self._run, daemon=True)
        t.start()
        if wait:
            t.join()
        return True

    def _set(self, msg: str) -> None:
        self.status.message = msg

    def _run(self) -> None:
        try:
            with self.sessions() as s:
                last = s.scalar(select(func.max(Activity.start_time)))
            # solapa 7 días con lo último que ya tengo: solo baja lo que falta
            start = (last.date() - timedelta(days=7)) if last else DEFAULT_START
            today = date.today()
            self._set("Consultando Garmin…")
            client = self.client_factory()
            res = export_range(client, self.store, start, today, on_progress=self._set)
            self._set("Actualizando peso…")
            export_weight(client, self.store, today - timedelta(days=364), today, merge=True)
            try:  # los rangos de zonas son un extra: si falla no se pierde el sync
                zones = client.heart_rate_zones()
                if zones:
                    self.store.save_hr_zones(zones)
            except Exception:  # noqa: BLE001
                pass
            self._set("Actualizando base de datos…")
            with self.sessions() as s:
                sync_db(s, self.store, only_missing=True)
            self.status.new = res.new
            self.status.state, self.status.message = "done", str(res)
        except BaseException as e:  # noqa: BLE001 — se reporta por la API, nunca con secretos
            self.status.state, self.status.error = "error", f"{type(e).__name__}: {str(e)[:200]}"

    def as_dict(self) -> dict:
        return asdict(self.status)
