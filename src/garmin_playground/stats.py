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
