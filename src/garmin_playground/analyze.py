"""Análisis rápido de la última actividad vs. actividades comparables."""
from __future__ import annotations

from statistics import mean

from .store import Store

RUN_TYPES = {"running", "trail_running", "treadmill_running", "track_running"}


def fmt_pace(speed_ms: float | None) -> str:
    if not speed_ms:
        return "-"
    s = 1000 / speed_ms
    return f"{int(s // 60)}:{int(round(s % 60)):02d} /km"


def fmt_dur(sec: float | None) -> str:
    if not sec:
        return "-"
    sec = int(sec)
    return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}"


def _type(a: dict) -> str:
    return (a.get("activityType") or {}).get("typeKey", "")


def comparables(target: dict, history: list[dict], n: int = 5, tol: float = 0.25) -> list[dict]:
    """Misma familia de deporte, distancia ±tol, anteriores a la actividad."""
    d = target.get("distance") or 0
    fam = RUN_TYPES if _type(target) in RUN_TYPES else {_type(target)}
    cand = [a for a in history
            if a["activityId"] != target["activityId"]
            and a.get("startTimeLocal", "") < target.get("startTimeLocal", "")
            and _type(a) in fam
            and d and abs((a.get("distance") or 0) - d) / d <= tol]
    return cand[-n:]


def _row(a: dict) -> str:
    return (f"| {a.get('startTimeLocal','')[:10]} | {(a.get('distance') or 0)/1000:.2f} km "
            f"| {fmt_dur(a.get('duration'))} | {fmt_pace(a.get('averageSpeed'))} "
            f"| {a.get('averageHR') or '-'} | {a.get('elevationGain') or 0:.0f} m |")


def report(store: Store, activity_id: int | None = None) -> tuple[str, str]:
    """Devuelve (nombre_archivo, markdown) del análisis de la actividad."""
    acts = store.load_summaries()
    if not acts:
        raise SystemExit("No hay actividades exportadas. Corre `garmin export` primero.")
    a = next((x for x in acts if x["activityId"] == activity_id), None) if activity_id else acts[-1]
    if a is None:
        raise SystemExit(f"Actividad {activity_id} no encontrada")
    comps = comparables(a, acts)
    md = [f"# {a.get('activityName','Actividad')} — {a.get('startTimeLocal','')[:16]}",
          f"*Tipo: {_type(a)} · id {a['activityId']}*", "",
          "## Resumen",
          f"- Distancia: **{(a.get('distance') or 0)/1000:.2f} km**",
          f"- Tiempo: **{fmt_dur(a.get('duration'))}**",
          f"- Ritmo medio: **{fmt_pace(a.get('averageSpeed'))}**",
          f"- FC media / máx: **{a.get('averageHR') or '-'} / {a.get('maxHR') or '-'}** bpm",
          f"- Desnivel +: **{a.get('elevationGain') or 0:.0f} m**", ""]
    if comps:
        md += ["## Comparación con actividades similares (distancia ±25%)",
               "| Fecha | Dist | Tiempo | Ritmo | FC | D+ |", "|---|---|---|---|---|---|"]
        md += [_row(c) for c in comps] + [_row(a) + " ← **esta**", ""]
        sp = [c["averageSpeed"] for c in comps if c.get("averageSpeed")]
        hr = [c["averageHR"] for c in comps if c.get("averageHR")]
        if sp and a.get("averageSpeed"):
            diff = 1000 / mean(sp) - 1000 / a["averageSpeed"]
            md.append(f"- Ritmo vs. promedio de comparables: **{abs(diff):.0f} s/km "
                      f"{'más rápido' if diff > 0 else 'más lento'}**")
        if hr and a.get("averageHR"):
            md.append(f"- FC media vs. comparables: **{a['averageHR'] - mean(hr):+.0f} bpm**")
        if sp and hr and a.get("averageSpeed") and a.get("averageHR"):
            eff_now = a["averageSpeed"] / a["averageHR"]
            eff_prev = mean(c["averageSpeed"] / c["averageHR"] for c in comps
                            if c.get("averageSpeed") and c.get("averageHR"))
            md.append(f"- Eficiencia (velocidad/FC): **{(eff_now / eff_prev - 1) * 100:+.1f}%**")
    else:
        md.append("_Sin actividades comparables previas todavía._")
    if (store.fit / f"{a['activityId']}.zip").exists():
        md += ["", "_Archivo FIT disponible en data/fit para análisis a profundidad (FC, ritmo, altitud)._"]
    return f"{a.get('startTimeLocal','')[:10]}_{a['activityId']}.md", "\n".join(md) + "\n"
