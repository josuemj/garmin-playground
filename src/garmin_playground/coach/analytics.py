"""Capacidad del atleta calculada de forma determinística a partir de la DB. El LLM nunca calcula: lee esto."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from statistics import mean, median

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..groups import group_types
from ..models import Activity, GymSet, Weight
from ..stats import bucket_series
from .pace_zones import (ZONE_PCT, build_curve, fetch_run_samples, hr_zones, terrain_samples)
from .predict import predict_race

RUN = group_types("running") or []    # correr: running, trail y cinta (lo que carga tendones y define volumen y rampa)
WALK = group_types("walking") or []   # caminata y senderismo: van aparte, no suman al volumen de carrera
VERT = RUN + ["hiking"]               # capacidad vertical: el senderismo con desnivel también cuenta para una carrera de montaña
STD_DISTANCES = {"5000": 5.0, "10000": 10.0, "21098": 21.0975, "42195": 42.195}
_CACHE: dict[tuple, dict] = {}


def _monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _pace(seconds: float, km: float) -> str:
    s = round(seconds / km)
    return f"{s // 60}:{s % 60:02d}"


def freshness(db: Session, today: date) -> dict:
    last = db.scalar(select(func.max(Activity.start_time)))
    return {"today": today.isoformat(), "last_activity": last.date().isoformat() if last else None,
            "days_since_last": (today - last.date()).days if last else None,
            "activities": db.scalar(select(func.count()).select_from(Activity))}


def volume(db: Session, today: date) -> dict:
    """Volumen de carrera (running, trail y cinta; sin caminatas) por semana y su rampa."""
    first = _monday(today) - timedelta(weeks=26)
    rows = db.scalars(select(Activity).where(Activity.type_key.in_(RUN), Activity.start_time >= datetime.combine(first, datetime.min.time()))).all()
    weeks = bucket_series(rows, "week", first, today)
    partial = weeks[-1] if weeks and weeks[-1]["start"] == _monday(today).isoformat() else None
    done = weeks[:-1] if partial else weeks

    def avg(ws: list[dict], key: str) -> float:
        return round(mean(w[key] for w in ws), 1) if ws else 0.0

    last4, prev4 = done[-4:], done[-8:-4]
    ramp = round((sum(w["km"] for w in last4) / sum(w["km"] for w in prev4) - 1) * 100) if prev4 and sum(w["km"] for w in prev4) else None
    return {
        "weeks": [{k: w[k] for k in ("start", "km", "elevation_m", "seconds", "sessions")} for w in weeks[-12:]],
        "avg_km_4w": avg(last4, "km"), "avg_km_12w": avg(done[-12:], "km"), "avg_km_26w": avg(done, "km"),
        "avg_elev_4w": avg(last4, "elevation_m"), "peak_week_km_26w": max((w["km"] for w in done), default=0),
        "ramp_pct_4w_vs_prev4": ramp,
        "current_week_so_far": {k: partial[k] for k in ("km", "elevation_m", "sessions")} if partial else None,
    }


def consistency(db: Session, today: date) -> dict:
    first = _monday(today) - timedelta(weeks=12)
    rows = db.scalars(select(Activity).where(Activity.type_key.in_(RUN), Activity.start_time >= datetime.combine(first, datetime.min.time()))).all()
    weeks = bucket_series(rows, "week", first, today)[:-1]
    days = sorted({a.start_time.date() for a in rows})
    gaps = [(b - a).days for a, b in zip(days, days[1:])]
    return {"sessions_per_week_8w": round(mean(w["sessions"] for w in weeks[-8:]), 1) if weeks else 0,
            "empty_weeks_12w": sum(1 for w in weeks if w["sessions"] == 0), "longest_gap_days_12w": max(gaps, default=0)}


def records(db: Session) -> dict:
    def top(types: list[str], col):
        return db.execute(select(Activity).where(Activity.type_key.in_(types), col.is_not(None)).order_by(col.desc()).limit(1)).scalar()

    run, trail = top(["running"], Activity.distance_m), top(["trail_running"], Activity.distance_m)
    elev = top(VERT, Activity.elevation_gain_m)
    rows = db.scalars(select(Activity).where(Activity.type_key.in_(VERT))).all()
    weeks = sorted(bucket_series(rows, "week", min((a.start_time.date() for a in rows), default=date.today()), date.today()),
                   key=lambda w: -w["elevation_m"])[:1]
    fmt = lambda a: None if a is None else {"id": a.id, "date": a.start_time.date().isoformat(), "km": round((a.distance_m or 0) / 1000, 1),
                                           "elevation_m": round(a.elevation_gain_m or 0), "hours": round((a.duration_s or 0) / 3600, 1)}
    return {"longest_run": fmt(run), "longest_trail": fmt(trail), "most_elevation_activity": fmt(elev),
            "max_weekly_elevation": {"week": weeks[0]["start"], "elevation_m": weeks[0]["elevation_m"], "km": weeks[0]["km"]} if weeks else None,
            "long_trails": [{"km": round((a.distance_m or 0) / 1000, 1), "elevation_m": round(a.elevation_gain_m or 0), "seconds": round(a.duration_s or 0), "date": a.start_time.date().isoformat()}
                            for a in db.scalars(select(Activity).where(Activity.type_key == "trail_running", Activity.distance_m >= 30000).order_by(Activity.distance_m.desc()).limit(3))]}


def best_efforts(db: Session) -> dict:
    """Mejor tiempo por distancia (splits de Garmin) en carrera de calle/cinta; los trails no son comparables en plano."""
    best: dict[str, dict] = {}
    for a in db.scalars(select(Activity).where(Activity.type_key.in_(["running", "treadmill_running"]), Activity.best_splits.is_not(None))):
        for dist, secs in (a.best_splits or {}).items():
            if dist in ("1000", "1609", *STD_DISTANCES) and (dist not in best or secs < best[dist]["seconds"]):
                best[dist] = {"seconds": round(secs), "date": a.start_time.date().isoformat(), "activity_id": a.id}
    for dist, b in best.items():
        km = float(dist) / 1000
        b["pace_s_km"] = round(b["seconds"] / km)
        b["pace"] = _pace(b["seconds"], km)
    return dict(sorted(best.items(), key=lambda kv: float(kv[0])))


def hr_profile(db: Session, today: date, max_hr_override: int | None) -> dict:
    maxes = sorted(m for (m,) in db.execute(select(Activity.max_hr).where(Activity.type_key.in_(["running", "trail_running", "treadmill_running"]), Activity.max_hr.is_not(None))))
    q = lambda p: maxes[min(len(maxes) - 1, int(len(maxes) * p))] if maxes else None
    p99, p95 = q(0.99), q(0.95)
    used = max_hr_override or p99 or 190
    since = datetime.combine(today - timedelta(weeks=12), datetime.min.time())
    tot = [0.0] * 5
    for (z,) in db.execute(select(Activity.hr_zones_s).where(Activity.type_key.in_(RUN), Activity.start_time >= since, Activity.hr_zones_s.is_not(None))):
        for i, v in enumerate(z or []):  # JSON null llega como None
            tot[i] += v or 0
    s = sum(tot) or 1
    pct = [round(v / s * 100) for v in tot]
    return {"max_hr_observed": maxes[-1] if maxes else None, "max_hr_p95": p95, "max_hr_p99": p99, "max_hr_used": used,
            "max_hr_source": "perfil" if max_hr_override else "p99 observado", "zones": hr_zones(used),
            "zone_time_pct_12w": pct, "easy_pct": pct[0] + pct[1], "moderate_pct": pct[2], "hard_pct": pct[3] + pct[4],
            "note": "las zonas son % de la FC máx. (50-60-70-80-90); las zonas de tu reloj pueden diferir"}


def walking(db: Session, today: date, weeks: int = 12) -> dict:
    """Caminatas y senderismo de las últimas `weeks` semanas, aparte del running (no suman a su volumen ni a su rampa)."""
    since = datetime.combine(_monday(today) - timedelta(weeks=weeks), datetime.min.time())
    rows = db.scalars(select(Activity).where(Activity.type_key.in_(WALK), Activity.start_time >= since)).all()

    def tot(rs: list[Activity]) -> dict:
        return {"sessions": len(rs), "km": round(sum(a.distance_m or 0 for a in rs) / 1000, 1),
                "hours": round(sum(a.duration_s or 0 for a in rs) / 3600, 1), "elevation_m": round(sum(a.elevation_gain_m or 0 for a in rs))}

    last = db.scalar(select(func.max(Activity.start_time)).where(Activity.type_key.in_(WALK)))
    return {"window_weeks": weeks, "total": tot(rows), **{t: tot([a for a in rows if a.type_key == t]) for t in WALK},
            "last_session": last.date().isoformat() if last else None,
            "note": "no se suman al volumen ni a la rampa de running: cuentan como tiempo de pie y recuperación activa; el senderismo con desnivel sí suma a la capacidad vertical"}


def gym(db: Session, today: date) -> dict:
    first = _monday(today) - timedelta(weeks=12)
    since = datetime.combine(first, datetime.min.time())
    acts = db.scalars(select(Activity).where(Activity.type_key == "strength_training", Activity.start_time >= since)).all()
    weeks = bucket_series(acts, "week", first, today)[:-1]
    ex = db.execute(select(GymSet.exercise, func.count(), func.sum(GymSet.reps), func.max(GymSet.weight_kg))
                    .join(Activity, Activity.id == GymSet.activity_id)
                    .where(Activity.start_time >= since, GymSet.exercise != "unknown").group_by(GymSet.exercise)
                    .order_by(func.sum(GymSet.reps).desc()).limit(8)).all()
    total = db.execute(select(func.count(), func.sum(GymSet.weight_kg.is_not(None))).join(Activity, Activity.id == GymSet.activity_id).where(Activity.start_time >= since)).one()
    last = db.scalar(select(func.max(Activity.start_time)).where(Activity.type_key == "strength_training"))
    return {"sessions_per_week_12w": round(mean(w["sessions"] for w in weeks), 1) if weeks else 0,
            "sessions_12w": sum(w["sessions"] for w in weeks), "last_session": last.date().isoformat() if last else None,
            "top_exercises_12w": [{"exercise": e, "sets": n, "reps": int(r or 0), "max_weight_kg": w} for e, n, r, w in ex],
            "sets_12w": total[0], "sets_with_weight_pct": round((total[1] or 0) / total[0] * 100) if total[0] else 0,
            "note": "el reloj casi nunca guarda el peso levantado: hay que preguntarte tus cargas de trabajo"}


def weight(db: Session) -> dict:
    rows = db.execute(select(Weight.day, Weight.kg).order_by(Weight.day)).all()
    if not rows:
        return {"latest_kg": None}
    day, kg = rows[-1]
    def at(days: int):
        old = [r for r in rows if r[0] <= day - timedelta(days=days)]
        return round(kg - old[-1][1], 1) if old else None
    return {"latest_kg": kg, "latest_date": day.isoformat(), "change_30d": at(30), "change_90d": at(90), "records": len(rows)}


def _run_model(db: Session, today: date) -> dict:
    """Curvas ritmo↔FC y eficiencia aeróbica; costoso (muestras), por eso se cachea mientras no lleguen actividades nuevas."""
    key = (str(db.get_bind().url), db.scalar(select(func.count()).select_from(Activity)), str(db.scalar(select(func.max(Activity.start_time)))), today.isoformat())
    if key in _CACHE:
        return _CACHE[key]
    rows = fetch_run_samples(db, today - timedelta(days=365))
    model = {"rows": rows, "curves": {t: build_curve(db, t, rows=rows) for t in ("flat", "uphill")}}
    _CACHE.clear()
    _CACHE[key] = model
    return model


def curves(db: Session, today: date | None = None) -> dict:
    return _run_model(db, today or date.today())["curves"]


def efficiency(db: Session, today: date, max_hr: float) -> dict:
    """Ritmo medio en la banda aeróbica (70-78% FC máx.) sobre plano, por mes: si baja, estás más en forma."""
    lo, hi = max_hr * 0.70, max_hr * 0.78
    by_month: dict[str, list[float]] = {}
    for hr, pace, ym in terrain_samples(_run_model(db, today)["rows"], "flat"):
        if lo <= hr <= hi:
            by_month.setdefault(ym, []).append(pace)
    months = [{"month": m, "pace_s_km": round(median(v)), "pace": _pace(median(v), 1), "samples": len(v)}
              for m, v in sorted(by_month.items()) if len(v) >= 40][-12:]
    trend = None
    if len(months) >= 4:
        trend = round(mean(m["pace_s_km"] for m in months[-3:]) - mean(m["pace_s_km"] for m in months[:3]))  # s/km; negativo = mejora
    return {"band_bpm": [round(lo), round(hi)], "months": months, "trend_s_km_last3_vs_first3": trend}


def snapshot(db: Session, max_hr_override: int | None = None, today: date | None = None) -> dict:
    today = today or date.today()
    hrp = hr_profile(db, today, max_hr_override)
    be, rec = best_efforts(db), records(db)
    preds = {k: predict_race(be, d, 0.0) for k, d in STD_DISTANCES.items() if be}
    return {"freshness": freshness(db, today), "volume": volume(db, today), "consistency": consistency(db, today),
            "records": rec, "best_efforts": be, "hr": hrp, "efficiency": efficiency(db, today, hrp["max_hr_used"]),
            "walking": walking(db, today), "gym": gym(db, today), "weight": weight(db),
            "predictions_flat": {k: {"seconds": p["seconds"], "range_s": p["range_s"]} for k, p in preds.items() if p.get("ok")}}


def gym_sessions(db: Session, limit: int = 6) -> list[dict]:
    """Últimos entrenos de fuerza con series y repeticiones por ejercicio (el peso casi nunca viene del reloj)."""
    acts = db.scalars(select(Activity).where(Activity.type_key == "strength_training").order_by(Activity.start_time.desc()).limit(limit)).all()
    out = []
    for a in acts:
        per: dict[str, dict] = {}
        for ex, reps, w in db.execute(select(GymSet.exercise, GymSet.reps, GymSet.weight_kg).where(GymSet.activity_id == a.id)):
            e = per.setdefault(ex, {"exercise": ex, "sets": 0, "reps": 0, "max_weight_kg": None})
            e["sets"] += 1
            e["reps"] += reps or 0
            if w is not None:
                e["max_weight_kg"] = max(e["max_weight_kg"] or 0, w)
        out.append({"id": a.id, "date": a.start_time.date().isoformat(), "minutes": round((a.duration_s or 0) / 60), "avg_hr": a.avg_hr,
                    "exercises": sorted(per.values(), key=lambda e: -e["reps"])})
    return out
