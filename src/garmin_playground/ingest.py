"""Ingesta: data/ (archivos crudos) → DB. Idempotente y tolerante a FIT raros."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Callable

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from .fitparse import parse_fit, read_fit_bytes
from .models import Activity, GymSet, Lap, Sample, Weight
from .store import Store


@dataclass
class IngestReport:
    activities: int = 0
    with_samples: int = 0
    without_fit: int = 0
    samples: int = 0
    laps: int = 0
    gym_sets: int = 0
    weight: int = 0
    failed: list[tuple[int, str]] = field(default_factory=list)

    def __str__(self) -> str:
        s = (f"{self.activities} actividades, {self.with_samples} con series ({self.samples} muestras), "
             f"{self.laps} laps, {self.gym_sets} series de gym, {self.without_fit} sin FIT usable, {self.weight} pesos, "
             f"{len(self.failed)} FIT con error")
        for aid, err in self.failed[:10]:
            s += f"\n   ⚠ {aid}: {err}"
        return s


def _dt(s: str | None) -> datetime:
    return datetime.strptime(s[:19], "%Y-%m-%d %H:%M:%S") if s else datetime(1970, 1, 1)


def _best_splits(a: dict) -> dict | None:
    """fastestSplit_<metros> del resumen → {"5000": segundos}"""
    out = {k.split("_", 1)[1]: v for k, v in a.items() if k.startswith("fastestSplit_") and v}
    return out or None


def _activity_row(a: dict) -> dict:
    zones = [a.get(f"hrTimeInZone_{i}") for i in range(1, 6)]
    return {
        "id": int(a["activityId"]), "name": a.get("activityName"),
        "type_key": (a.get("activityType") or {}).get("typeKey", "unknown"),
        "start_time": _dt(a.get("startTimeLocal")),
        "duration_s": a.get("duration"), "moving_duration_s": a.get("movingDuration"),
        "distance_m": a.get("distance"),
        "elevation_gain_m": a.get("elevationGain"), "elevation_loss_m": a.get("elevationLoss"),
        "avg_speed": a.get("averageSpeed"), "max_speed": a.get("maxSpeed"),
        "avg_hr": a.get("averageHR"), "max_hr": a.get("maxHR"),
        "avg_cadence": a.get("averageRunningCadenceInStepsPerMinute"),
        "calories": a.get("calories"),
        "aerobic_te": a.get("aerobicTrainingEffect"), "anaerobic_te": a.get("anaerobicTrainingEffect"),
        "start_lat": a.get("startLatitude"), "start_lon": a.get("startLongitude"),
        "location_name": a.get("locationName"),
        "total_sets": a.get("totalSets"), "total_reps": a.get("totalReps"),
        "hr_zones_s": zones if any(z is not None for z in zones) else None,
        "best_splits": _best_splits(a),
        "has_samples": False, "has_gps": False,
    }


def ingest_activity(session: Session, store: Store, summary: dict, rep: IngestReport) -> None:
    row = _activity_row(summary)
    aid = row["id"]
    session.execute(delete(Activity).where(Activity.id == aid))  # cascada a samples/laps
    fit_zip = store.fit / f"{aid}.zip"
    parsed = None
    if fit_zip.exists():
        try:
            parsed = parse_fit(read_fit_bytes(fit_zip), row["type_key"])
        except Exception as e:  # noqa: BLE001 — un .fit raro no debe romper el rebuild
            rep.failed.append((aid, f"{type(e).__name__}: {str(e)[:80]}"))
    else:
        rep.without_fit += 1
    if parsed:
        row["avg_power"] = parsed.avg_power
        row["has_samples"] = bool(parsed.samples)
        row["has_gps"] = any(s["lat"] is not None for s in parsed.samples)
    session.execute(insert(Activity), [row])
    if parsed and parsed.samples:
        session.execute(insert(Sample), [{"activity_id": aid, **s} for s in parsed.samples])
        rep.samples += len(parsed.samples)
        rep.with_samples += 1
    if parsed and parsed.sets:
        session.execute(insert(GymSet), [{"activity_id": aid, **s} for s in parsed.sets])
        rep.gym_sets += len(parsed.sets)
    if parsed and parsed.laps:
        session.execute(insert(Lap), [{"activity_id": aid, **lap} for lap in parsed.laps])
        rep.laps += len(parsed.laps)
    rep.activities += 1


def ingest_weight(session: Session, store: Store, rep: IngestReport) -> None:
    by_day: dict[date, float] = {}
    for w in store.load_weight():
        if w.get("weight") and w.get("calendarDate"):
            by_day[date.fromisoformat(w["calendarDate"])] = round(w["weight"] / 1000, 2)  # g → kg
    session.execute(delete(Weight))
    if by_day:
        session.execute(insert(Weight), [{"day": d, "kg": kg} for d, kg in by_day.items()])
    rep.weight = len(by_day)


def sync_db(session: Session, store: Store, only_missing: bool = False,
            progress: Callable[[str], None] | None = None) -> IngestReport:
    """Rebuild completo, o solo actividades que faltan en la DB (only_missing)."""
    rep = IngestReport()
    have = set(session.scalars(select(Activity.id))) if only_missing else set()
    todo = [a for a in store.load_summaries() if int(a["activityId"]) not in have]
    for i, a in enumerate(todo, 1):
        ingest_activity(session, store, a, rep)
        if i % 25 == 0:
            session.commit()
            if progress:
                progress(f"{i}/{len(todo)}")
    ingest_weight(session, store, rep)
    session.commit()
    return rep
