"""Agregaciones compartidas por la API y el coach."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Iterable, Literal

Granularity = Literal["week", "month", "year"]


def start_of(d: date, g: Granularity) -> date:
    if g == "week":
        return d - timedelta(days=d.weekday())  # lunes
    return date(d.year, d.month if g == "month" else 1, 1)


def next_start(d: date, g: Granularity) -> date:
    if g == "week":
        return d + timedelta(weeks=1)
    if g == "year":
        return date(d.year + 1, 1, 1)
    return date(d.year + (d.month == 12), d.month % 12 + 1, 1)


def bucket_series(rows: Iterable, g: Granularity, first: date, last: date) -> list[dict]:
    """Volumen por periodo (km, desnivel, segundos, sesiones), con los periodos vacíos incluidos."""
    buckets: dict[date, dict] = {}
    cur, end = start_of(first, g), start_of(last, g)
    while cur <= end:
        buckets[cur] = {"start": cur.isoformat(), "km": 0.0, "elevation_m": 0.0, "seconds": 0.0, "sessions": 0}
        cur = next_start(cur, g)
    for a in rows:
        b = buckets.get(start_of(a.start_time.date(), g))
        if b:
            b["km"] += (a.distance_m or 0) / 1000
            b["elevation_m"] += a.elevation_gain_m or 0
            b["seconds"] += a.duration_s or 0
            b["sessions"] += 1
    return [{**b, "km": round(b["km"], 2), "elevation_m": round(b["elevation_m"]), "seconds": round(b["seconds"])}
            for b in buckets.values()]


def summarize(rows) -> dict:
    """Totales de un conjunto de actividades (km, tiempo, desnivel, ritmo medio ponderado, FC media, desglose por tipo)."""
    km = sum((a.distance_m or 0) for a in rows) / 1000
    secs = sum((a.duration_s or 0) for a in rows)
    hr_w = sum((a.avg_hr or 0) * (a.duration_s or 0) for a in rows if a.avg_hr)
    hr_t = sum((a.duration_s or 0) for a in rows if a.avg_hr)
    moving = sum((a.duration_s or 0) for a in rows if a.distance_m)  # tiempo de las que tienen distancia
    by_type: dict[str, dict] = {}
    for a in rows:
        t = by_type.setdefault(a.type_key, {"type_key": a.type_key, "sessions": 0, "km": 0.0, "seconds": 0.0})
        t["sessions"] += 1
        t["km"] += (a.distance_m or 0) / 1000
        t["seconds"] += a.duration_s or 0
    return {
        "sessions": len(rows), "km": round(km, 2), "seconds": round(secs),
        "elevation_m": round(sum((a.elevation_gain_m or 0) for a in rows)),
        "avg_speed": (km * 1000 / moving) if moving and km else None,  # m/s ponderado por tiempo
        "avg_hr": (hr_w / hr_t) if hr_t else None,
        "longest_km": round(max(((a.distance_m or 0) for a in rows), default=0) / 1000, 2),
        "by_type": sorted(({**t, "km": round(t["km"], 2), "seconds": round(t["seconds"])} for t in by_type.values()),
                          key=lambda t: -t["sessions"]),
    }
