"""Exportación por rango y sync incremental (con chequeo de semana completa)."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Callable

from .client import GarminClient, GarminHTTPError
from .store import Store


@dataclass
class Result:
    listed: int = 0
    new: int = 0
    skipped: bool = False
    failed: int = 0

    def __str__(self) -> str:
        if self.skipped:
            return f"{self.listed} actividades en Garmin, todas ya exportadas → nada que hacer"
        extra = f"; {self.failed} con errores (se reintentan al volver a correr)" if self.failed else ""
        return f"{self.listed} actividades en Garmin, {self.new} nuevas exportadas{extra}"


def export_range(client: GarminClient, store: Store, start: date, end: date,
                 details: bool = True, force: bool = False,
                 on_progress: Callable[[str], None] | None = None) -> Result:
    """Exporta actividades del rango. Solo baja lo que falta (salvo force)."""
    res = Result()
    known = store.known_ids()
    for a in client.iter_activities(start, end):
        res.listed += 1
        aid = int(a["activityId"])
        is_new = aid not in known
        if is_new or force:
            store.save_summary(a)
        if details and (is_new or force or not store.has_details(aid)):
            msg = f"[{res.listed}] {str(a.get('startTimeLocal',''))[:10]} {a.get('activityName','')} ({aid})"
            print(msg, flush=True)
            if on_progress:
                on_progress(msg)
            try:
                d = client.activity_details(aid)
                if d:
                    store.save_details(aid, d)
                f = client.download_fit(aid)
                if f:
                    store.save_fit(aid, f)
            except GarminHTTPError as e:  # una actividad rara no debe frenar todo
                res.failed += 1
                print(f"   ⚠ {e}", flush=True)
        if is_new:
            res.new += 1
    res.skipped = res.new == 0 and res.failed == 0
    return res


def week_bounds(day: date) -> tuple[date, date]:
    mon = day - timedelta(days=day.weekday())
    return mon, mon + timedelta(days=6)


def sync_week(client: GarminClient, store: Store, day: date) -> Result:
    """Job semanal: consulta la lista (1 llamada) y solo exporta si falta algo."""
    start, end = week_bounds(day)
    known = store.known_ids()
    remote = list(client.iter_activities(start, end))
    missing = [a for a in remote
               if int(a["activityId"]) not in known
               or not store.has_details(int(a["activityId"]))]
    if not missing:
        return Result(listed=len(remote), skipped=True)
    return export_range(client, store, start, end)


def export_weight(client: GarminClient, store: Store, start: date, end: date,
                  merge: bool = False) -> None:
    w = client.weight(start, end)
    if w and merge:  # conserva lo ya exportado; lo nuevo gana por calendarDate
        by_day = {r["calendarDate"]: r for r in store.load_weight()}
        by_day.update({r["calendarDate"]: r for r in w})
        w = [by_day[k] for k in sorted(by_day)]
    if w:
        store.save_weight(w)
