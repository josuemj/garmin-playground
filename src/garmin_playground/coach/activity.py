"""Análisis fino de UNA actividad desde sus muestras (tiempo por zona, parciales, deriva de FC, potencia).

Determinístico: el modelo lee estos números, no los calcula.
"""
from __future__ import annotations

from datetime import timedelta
from statistics import mean

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Activity, Lap, Sample
from .pace_zones import fmt_pace, hr_zones, zone_of

RUN_TYPES = {"running", "trail_running", "treadmill_running", "walking", "hiking"}
MAX_DT = 10  # un hueco mayor a 10 s (pausa) no cuenta como tiempo en zona


def _speed_label(type_key: str, speed: float | None) -> str | None:
    if not speed or speed < 0.3:
        return None
    return f"{fmt_pace(1000 / speed)} /km" if type_key in RUN_TYPES else f"{speed * 3.6:.1f} km/h"


def _zone_time(rows: list[Sample], max_hr: float) -> list[float]:
    secs = [0.0] * 6  # índice 0 = bajo Z1
    for a, b in zip(rows, rows[1:]):
        if a.hr is None:
            continue
        dt = min(b.t - a.t, MAX_DT)
        if dt > 0:
            secs[zone_of(a.hr, max_hr)] += dt
    return secs


def _splits(rows: list[Sample], step_m: float, type_key: str) -> list[dict]:
    out, start = [], None
    nxt = step_m
    for r in rows:
        if r.distance_m is None:
            continue
        if start is None:
            start = r
            continue
        if r.distance_m >= nxt:
            seg = [x for x in rows if x.distance_m is not None and start.distance_m <= x.distance_m <= r.distance_m]
            hrs = [x.hr for x in seg if x.hr is not None]
            alts = [x.altitude for x in seg if x.altitude is not None]
            gain = sum(max(0.0, b - a) for a, b in zip(alts, alts[1:])) if len(alts) > 1 else None
            dur = r.t - start.t
            dist = r.distance_m - start.distance_m
            out.append({"km_end": round(r.distance_m / 1000, 2), "seconds": dur,
                        "speed": _speed_label(type_key, dist / dur if dur else None),
                        "avg_hr": round(mean(hrs)) if hrs else None, "elev_gain_m": round(gain) if gain is not None else None})
            start, nxt = r, nxt + step_m
    return out


def _drift(rows: list[Sample], type_key: str) -> dict | None:
    """Primera mitad vs segunda mitad (por tiempo): cuánto sube la FC a igual esfuerzo = deriva cardíaca."""
    pts = [r for r in rows if r.hr is not None and r.speed is not None and r.speed > 0.5]
    if len(pts) < 120:
        return None
    mid = pts[0].t + (pts[-1].t - pts[0].t) / 2
    h1, h2 = [r for r in pts if r.t <= mid], [r for r in pts if r.t > mid]
    hr1, hr2 = mean(r.hr for r in h1), mean(r.hr for r in h2)
    v1, v2 = mean(r.speed for r in h1), mean(r.speed for r in h2)
    ef1, ef2 = v1 / hr1, v2 / hr2
    return {"first_half": {"avg_hr": round(hr1), "speed": _speed_label(type_key, v1)},
            "second_half": {"avg_hr": round(hr2), "speed": _speed_label(type_key, v2)},
            "hr_change_pct": round((hr2 - hr1) / hr1 * 100, 1),
            "efficiency_change_pct": round((ef2 - ef1) / ef1 * 100, 1),
            "note": "efficiency = velocidad / FC; negativa = en la 2ª mitad rindió menos por latido (fatiga, calor, deshidratación o ritmo desigual). "
                    "Por debajo de ~-5% es deriva notable; una subida de FC con terreno distinto no siempre es fatiga"}


def _power(rows: list[Sample]) -> dict | None:
    pw = [(r.t, r.power) for r in rows if r.power is not None]
    if len(pw) < 60:
        return None
    vals = [p for _, p in pw]
    avg = mean(vals)
    roll = [mean(vals[max(0, i - 29):i + 1]) for i in range(len(vals))]
    np_ = mean(x ** 4 for x in roll) ** 0.25
    return {"avg_w": round(avg), "normalized_w": round(np_), "variability_index": round(np_ / avg, 2) if avg else None,
            "max_w": round(max(vals)), "pct_time_zero": round(sum(1 for v in vals if v < 5) / len(vals) * 100),
            "note": "VI cercano a 1.0 = esfuerzo constante; >1.1 = muy variable. Sin FTP del atleta no hay zonas de potencia"}


def _similar(db: Session, a: Activity, limit: int = 5) -> list[dict]:
    if not a.distance_m:
        return []
    q = select(Activity).where(Activity.type_key == a.type_key, Activity.id != a.id, Activity.start_time < a.start_time,
                               Activity.distance_m.between(a.distance_m * 0.7, a.distance_m * 1.3)).order_by(Activity.start_time.desc()).limit(limit)
    return [{"id": s.id, "date": s.start_time.date().isoformat(), "km": round(s.distance_m / 1000, 1), "avg_hr": round(s.avg_hr) if s.avg_hr else None,
             "speed": _speed_label(s.type_key, s.avg_speed), "elev_m": round(s.elevation_gain_m or 0)} for s in db.scalars(q)]


def activity_detail(db: Session, activity_id: int, max_hr: float) -> dict:
    a = db.get(Activity, activity_id)
    if a is None:
        return {"error": "actividad no encontrada"}
    rows = db.scalars(select(Sample).where(Sample.activity_id == a.id).order_by(Sample.t)).all()
    out: dict = {
        "id": a.id, "name": a.name, "type": a.type_key, "date": a.start_time.isoformat(timespec="minutes"),
        "km": round((a.distance_m or 0) / 1000, 2), "minutes": round((a.duration_s or 0) / 60, 1),
        "moving_minutes": round((a.moving_duration_s or 0) / 60, 1), "elev_gain_m": round(a.elevation_gain_m or 0), "elev_loss_m": round(a.elevation_loss_m or 0),
        "avg_speed": _speed_label(a.type_key, a.avg_speed), "max_speed": _speed_label(a.type_key, a.max_speed),
        "avg_hr": round(a.avg_hr) if a.avg_hr else None, "max_hr": round(a.max_hr) if a.max_hr else None,
        "avg_cadence": round(a.avg_cadence) if a.avg_cadence else None, "calories": round(a.calories) if a.calories else None,
        "aerobic_te": a.aerobic_te, "anaerobic_te": a.anaerobic_te, "has_samples": bool(rows),
    }
    out["similar_previous"] = _similar(db, a)
    if not rows:
        out["note"] = "sin muestras del FIT: solo hay el resumen"
        return out
    zt = _zone_time(rows, max_hr)
    total = sum(zt) or 1
    out["hr_zones"] = {"max_hr_used": round(max_hr), "bounds": hr_zones(max_hr),
                       "minutes": {f"Z{i}": round(zt[i] / 60, 1) for i in range(1, 6)}, "minutes_below_z1": round(zt[0] / 60, 1),
                       "pct": {f"Z{i}": round(zt[i] / total * 100) for i in range(1, 6)},
                       "note": "calculado desde las muestras con la FC máx. del atleta (50-60-70-80-90%); el reloj puede usar otros límites"}
    if a.hr_zones_s:
        out["hr_zones"]["watch_minutes"] = {f"Z{i + 1}": round((v or 0) / 60, 1) for i, v in enumerate(a.hr_zones_s)}
    out["splits"] = _splits(rows, 1000 if a.type_key in RUN_TYPES else 5000, a.type_key)
    out["splits_note"] = "por km" if a.type_key in RUN_TYPES else "por 5 km"
    out["hr_drift"] = _drift(rows, a.type_key)
    out["power"] = _power(rows)
    laps = db.scalars(select(Lap).where(Lap.activity_id == a.id).order_by(Lap.idx)).all()
    if 1 < len(laps) <= 30:
        out["laps"] = [{"n": l.idx + 1, "min": round((l.duration_s or 0) / 60, 1), "km": round((l.distance_m or 0) / 1000, 2),
                        "speed": _speed_label(a.type_key, l.avg_speed), "avg_hr": round(l.avg_hr) if l.avg_hr else None} for l in laps]
    return out
