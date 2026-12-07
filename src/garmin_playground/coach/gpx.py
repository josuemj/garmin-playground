"""Análisis determinístico de rutas GPX: distancia, desnivel, subidas, pendientes y puntos de interés.
El modelo recibe este resumen compacto, nunca el XML crudo (miles de puntos)."""
from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from dataclasses import dataclass

from .predict import equivalent_km

STEP_M = 20  # remuestreo por distancia
SMOOTH = 3  # ventana (pasos) de suavizado de altitud ≈ 60 m
HYST_M = 2.0  # un cambio de altitud solo cuenta si supera esto (ruido del GPS/barómetro)
# Calibrado con 14 actividades reales del atleta (D+ de Garmin 300-5,800 m): este método da ~10% MENOS desnivel que Garmin
# (mediana -9.9%, con o sin suavizado). El factor lo expresa en la misma unidad que sus trails registrados.
GARMIN_FACTOR = 1.11
GRADE_BUCKETS = [(-1e9, -15, "bajada >15%"), (-15, -8, "bajada 8-15%"), (-8, -3, "bajada 3-8%"), (-3, 3, "plano ±3%"),
                 (3, 8, "subida 3-8%"), (8, 15, "subida 8-15%"), (15, 1e9, "subida >15%")]


class GpxError(ValueError):
    pass


@dataclass
class Pt:
    lat: float
    lon: float
    ele: float | None


def _tag(el) -> str:
    return el.tag.rsplit("}", 1)[-1]


def haversine(a: tuple[float, float], b: tuple[float, float]) -> float:
    R, rad = 6371000.0, math.pi / 180
    dlat, dlon = (b[0] - a[0]) * rad, (b[1] - a[1]) * rad
    h = math.sin(dlat / 2) ** 2 + math.cos(a[0] * rad) * math.cos(b[0] * rad) * math.sin(dlon / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def parse(data: bytes) -> tuple[list[Pt], list[dict], str | None]:
    """→ (puntos de la ruta, waypoints [{name, lat, lon}], nombre). Acepta <trk>, <rte> y <wpt>."""
    try:
        root = ET.fromstring(data)
    except ET.ParseError as e:
        raise GpxError(f"no es un XML válido: {e}") from e
    if _tag(root) != "gpx":
        raise GpxError("no parece un archivo GPX")
    pts: list[Pt] = []
    for el in root.iter():
        if _tag(el) in ("trkpt", "rtept"):
            try:
                lat, lon = float(el.attrib["lat"]), float(el.attrib["lon"])
            except (KeyError, ValueError):
                continue
            ele = next((float(c.text) for c in el if _tag(c) == "ele" and c.text), None)
            pts.append(Pt(lat, lon, ele))
    wpts = []
    for el in root.iter():
        if _tag(el) == "wpt" and "lat" in el.attrib:
            name = next((c.text for c in el if _tag(c) == "name" and c.text), None)
            wpts.append({"name": name or "punto", "lat": float(el.attrib["lat"]), "lon": float(el.attrib["lon"])})
    title = next((el.text for el in root.iter() if _tag(el) == "name" and el.text and _tag(el) == "name"), None)
    if len(pts) < 2:
        raise GpxError("el GPX no tiene una ruta (trk/rte con al menos 2 puntos)")
    return pts, wpts, title


def _resample(pts: list[Pt]) -> tuple[list[float], list[float] | None, float]:
    """Distancia acumulada → altitud cada STEP_M metros (interpolada). Devuelve (km_por_paso, altitudes|None, distancia_total_m)."""
    cum = [0.0]
    for a, b in zip(pts, pts[1:]):
        cum.append(cum[-1] + haversine((a.lat, a.lon), (b.lat, b.lon)))
    total = cum[-1]
    has_ele = sum(p.ele is not None for p in pts) >= 0.9 * len(pts)
    n = int(total // STEP_M) + 1
    if not has_ele:
        return [i * STEP_M for i in range(n)], None, total
    eles = [p.ele if p.ele is not None else 0.0 for p in pts]
    out, j = [], 0
    for i in range(n):
        d = i * STEP_M
        while j < len(cum) - 2 and cum[j + 1] < d:
            j += 1
        span = cum[j + 1] - cum[j] or 1.0
        u = min(1.0, max(0.0, (d - cum[j]) / span))
        out.append(eles[j] + (eles[j + 1] - eles[j]) * u)
    sm = []
    for i in range(len(out)):
        w = out[max(0, i - SMOOTH // 2): i + SMOOTH // 2 + 1]
        sm.append(sum(w) / len(w))
    return [i * STEP_M for i in range(n)], sm, total


def _hysteresis(ele: list[float]) -> tuple[float, float]:
    gain = loss = 0.0
    ref = ele[0]
    for e in ele[1:]:
        if e - ref >= HYST_M:
            gain += e - ref; ref = e
        elif ref - e >= HYST_M:
            loss += ref - e; ref = e
    return gain, loss


def _climbs(d: list[float], ele: list[float], sign: int, min_gain: float = 100, dip: float = 20) -> list[dict]:
    """Subidas (sign=1) o bajadas (sign=-1) sostenidas ≥ min_gain m, tolerando retrocesos de hasta `dip` m."""
    out, i, n = [], 0, len(ele)
    e = [x * sign for x in ele]
    while i < n - 1:
        start, peak, pi = i, e[i], i
        j = i
        while j < n and e[j] >= peak - dip:
            if e[j] > peak:
                peak, pi = e[j], j
            j += 1
        if peak - e[start] >= min_gain:
            length = d[pi] - d[start]
            out.append({"start_km": round(d[start] / 1000, 1), "end_km": round(d[pi] / 1000, 1), "length_km": round(length / 1000, 2),
                        "gain_m": round(peak - e[start]), "avg_grade_pct": round((peak - e[start]) / length * 100, 1) if length else None})
            i = pi + 1
        else:
            i = start + 1 if j <= start + 1 else min(j, start + max(1, int(500 / STEP_M)))
    return sorted(out, key=lambda c: -c["gain_m"])[:8]


def analyze(data: bytes, name: str | None = None) -> dict:
    pts, wpts, title = parse(data)
    d, ele, total = _resample(pts)
    km = total / 1000
    res: dict = {"name": name or title, "distance_km": round(km, 2), "points": len(pts), "has_elevation": ele is not None}
    if ele is None:
        res["note"] = "el GPX no trae altitud; no se puede calcular desnivel (se puede pedir al atleta el dato oficial de la carrera)"
        return res
    gain, loss = _hysteresis(ele)
    g_eq = gain * GARMIN_FACTOR
    res.update({"elevation_gain_m": round(gain), "elevation_gain_garmin_equiv_m": round(g_eq), "elevation_loss_m": round(loss),
                "min_alt_m": round(min(ele)), "max_alt_m": round(max(ele)), "start_alt_m": round(ele[0]), "finish_alt_m": round(ele[-1]),
                "dplus_per_km": round(g_eq / km, 1) if km else None, "equivalent_km": round(equivalent_km(km, g_eq), 1),
                "elevation_note": "elevation_gain_m es lo que mide este análisis; en las actividades del atleta Garmin cuenta ~11% más, "
                                  "por eso se da también el equivalente Garmin (úsalo para comparar con sus trails y para predecir). "
                                  "Compáralo con el desnivel oficial de la carrera."})
    # pendiente cada 100 m → reparto de la distancia por tipo de terreno
    step = max(1, int(100 / STEP_M))
    buckets = {label: 0.0 for _, _, label in GRADE_BUCKETS}
    for i in range(0, len(ele) - step, step):
        g = (ele[i + step] - ele[i]) / (d[i + step] - d[i]) * 100
        label = next(lb for lo, hi, lb in GRADE_BUCKETS if lo <= g < hi)
        buckets[label] += (d[i + step] - d[i]) / 1000
    res["terrain_km"] = {k: round(v, 1) for k, v in buckets.items()}
    # por kilómetro (compacto): [km, +m, -m]
    per_km, k = [], 0
    while k * 1000 < d[-1]:
        i0, i1 = int(k * 1000 / STEP_M), min(len(ele) - 1, int((k + 1) * 1000 / STEP_M))
        seg = [ele[i + 1] - ele[i] for i in range(i0, i1)]
        per_km.append([k + 1, round(sum(x for x in seg if x > 0)), round(-sum(x for x in seg if x < 0))])
        k += 1
    res["per_km_gain_loss"] = per_km if km <= 120 else per_km[::5]
    res["climbs"], res["descents"] = _climbs(d, ele, 1), _climbs(d, ele, -1)
    # waypoints (avituallamientos, cumbres…) → km sobre la ruta (punto más cercano)
    if wpts:
        route = [(p.lat, p.lon) for p in pts]
        cum = [0.0]
        for a, b in zip(route, route[1:]):
            cum.append(cum[-1] + haversine(a, b))
        marks = []
        for w in wpts[:40]:
            idx = min(range(len(route)), key=lambda i: (route[i][0] - w["lat"]) ** 2 + (route[i][1] - w["lon"]) ** 2)
            marks.append({"name": w["name"], "km": round(cum[idx] / 1000, 1), "alt_m": round(pts[idx].ele) if pts[idx].ele is not None else None})
        res["waypoints"] = sorted(marks, key=lambda m: m["km"])
    return res


def segment(data: bytes, start_km: float, end_km: float, resolution_m: int = 250) -> dict:
    """Zoom en un tramo de la ruta: perfil (km, altitud, pendiente) a la resolución pedida, desnivel y waypoints dentro del tramo."""
    pts, wpts, _ = parse(data)
    d, ele, total = _resample(pts)
    if ele is None:
        return {"error": "el GPX no trae altitud"}
    if not (0 <= start_km < end_km):
        raise GpxError("tramo inválido: start_km debe ser menor que end_km")
    end_km = min(end_km, total / 1000)
    if start_km >= end_km:
        raise GpxError(f"la ruta mide {total / 1000:.1f} km")
    resolution_m = max(STEP_M, min(int(resolution_m), 2000))
    i0, i1 = int(start_km * 1000 / STEP_M), int(end_km * 1000 / STEP_M)
    seg = ele[i0:i1 + 1]
    gain, loss = _hysteresis(seg) if len(seg) > 1 else (0.0, 0.0)
    stride = max(1, resolution_m // STEP_M)
    prof = []
    for i in range(i0, i1 + 1, stride):
        j = min(i + stride, len(ele) - 1)
        grade = (ele[j] - ele[i]) / (d[j] - d[i]) * 100 if d[j] > d[i] else 0.0
        prof.append([round(d[i] / 1000, 2), round(ele[i]), round(grade, 1)])
    grades = [p[2] for p in prof[:-1]] or [0.0]
    route = [(p.lat, p.lon) for p in pts]
    cum = [0.0]
    for a, b in zip(route, route[1:]):
        cum.append(cum[-1] + haversine(a, b))
    marks = []
    for w in wpts[:60]:
        idx = min(range(len(route)), key=lambda i: (route[i][0] - w["lat"]) ** 2 + (route[i][1] - w["lon"]) ** 2)
        if start_km <= cum[idx] / 1000 <= end_km:
            marks.append({"name": w["name"], "km": round(cum[idx] / 1000, 1)})
    return {"start_km": round(start_km, 2), "end_km": round(end_km, 2), "length_km": round(end_km - start_km, 2),
            "gain_m": round(gain), "gain_garmin_equiv_m": round(gain * GARMIN_FACTOR), "loss_m": round(loss),
            "avg_grade_pct": round((seg[-1] - seg[0]) / ((end_km - start_km) * 1000) * 100, 1), "max_grade_pct": round(max(grades), 1),
            "min_grade_pct": round(min(grades), 1), "profile_km_alt_grade": prof, "waypoints": sorted(marks, key=lambda m: m["km"])}
