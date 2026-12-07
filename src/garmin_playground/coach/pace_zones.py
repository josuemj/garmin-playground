"""Mapa personal ritmo ↔ FC ↔ zona, aprendido de TUS muestras (no de tablas genéricas)."""
from __future__ import annotations

from bisect import bisect_left
from dataclasses import dataclass
from datetime import date, timedelta
from statistics import median

from sqlalchemy import text
from sqlalchemy.orm import Session

# Zonas como % de la FC máxima (límites inferiores): Z1 50-60 · Z2 60-70 · Z3 70-80 · Z4 80-90 · Z5 90-100
ZONE_PCT = [(0.50, 0.60), (0.60, 0.70), (0.70, 0.80), (0.80, 0.90), (0.90, 1.00)]
TERRAINS = {"flat": (-0.02, 0.02), "uphill": (0.05, 0.15)}  # pendiente (m/m) en la ventana de ~10 s
RUN_TYPES = ("running", "trail_running", "treadmill_running")
BIN = 10  # s/km por casilla
WIN = 20  # muestras por ventana
MIN_PER_BIN = 25  # ventanas mínimas para fiarse de una casilla
MAX_PACE = {"flat": 600, "uphill": 1200}  # s/km: más lento que esto ya no es correr


def hr_zones(max_hr: float) -> list[dict]:
    return [{"zone": i + 1, "min_bpm": round(max_hr * lo), "max_bpm": round(max_hr * hi)} for i, (lo, hi) in enumerate(ZONE_PCT)]


def zone_of(hr: float, max_hr: float) -> int:
    p = hr / max_hr
    return next((i + 1 for i, (_, hi) in enumerate(ZONE_PCT) if p < hi), 5) if p >= ZONE_PCT[0][0] else 0  # 0 = bajo Z1


@dataclass
class Bin:
    pace: float  # s/km (centro de la casilla)
    hr: float  # mediana (ya suavizada para ser monótona)
    p25: float
    p75: float
    n: int


def _isotonic_decreasing(vals: list[float], weights: list[int]) -> list[float]:
    """Pool-adjacent-violators: la FC debe bajar al ir más lento (pace mayor)."""
    blocks: list[list[float]] = []  # [valor, peso, tamaño]
    for v, w in zip(vals, weights):
        blocks.append([v, w, 1])
        while len(blocks) > 1 and blocks[-2][0] < blocks[-1][0]:
            v2, w2, n2 = blocks.pop()
            v1, w1, n1 = blocks.pop()
            blocks.append([(v1 * w1 + v2 * w2) / (w1 + w2), w1 + w2, n1 + n2])
    out: list[float] = []
    for v, _, n in blocks:
        out += [v] * n
    return out


def fetch_run_samples(db: Session, since: date) -> list[tuple]:
    """(FC, ritmo s/km, pendiente|None, tipo, 'YYYY-MM') por ventanas de ~20 muestras con ritmo ESTABLE.

    La velocidad instantánea es ruidosa y la FC tarda en responder: se promedian ambas en la ventana y se descartan
    las ventanas con arranques/frenadas (>30% de variación). Se toma 1 de cada 10 s para reducir autocorrelación.
    """
    types = ",".join(f"'{t}'" for t in RUN_TYPES)
    return db.execute(text(f"""
        WITH w AS (
            SELECT s.t AS t, a.type_key AS type_key, substr(a.start_time, 1, 7) AS ym,
                   AVG(s.speed) OVER win AS sp, MIN(s.speed) OVER win AS spmin, MAX(s.speed) OVER win AS spmax,
                   AVG(s.hr) OVER win AS hra, COUNT(*) OVER win AS n,
                   (s.altitude - LAG(s.altitude, {WIN}) OVER ord) AS dalt,
                   (s.distance_m - LAG(s.distance_m, {WIN}) OVER ord) AS ddist
            FROM samples s JOIN activities a ON a.id = s.activity_id
            WHERE a.type_key IN ({types}) AND a.start_time >= :since AND s.hr IS NOT NULL AND s.speed > 0.8
            WINDOW ord AS (PARTITION BY s.activity_id ORDER BY s.t),
                   win AS (ord ROWS BETWEEN {WIN - 1} PRECEDING AND CURRENT ROW)
        )
        SELECT hra, 1000.0 / sp,
               CASE WHEN ddist > 5 AND dalt IS NOT NULL THEN dalt / ddist ELSE NULL END, type_key, ym
        FROM w
        WHERE n = {WIN} AND (spmax - spmin) <= 0.3 * sp AND t % 10 = 0
    """), {"since": since.isoformat()}).all()


def terrain_samples(rows: list[tuple], terrain: str):
    """Filtra por terreno; en cinta (sin altitud) se asume plano."""
    lo_g, hi_g = TERRAINS[terrain]
    for hr, pace, grade, type_key, ym in rows:
        if grade is None:
            if not (terrain == "flat" and type_key == "treadmill_running"):
                continue
            grade = 0.0
        if lo_g <= grade <= hi_g and 150 <= pace <= MAX_PACE[terrain]:
            yield hr, pace, ym


def build_curve(db: Session, terrain: str = "flat", since: date | None = None, today: date | None = None,
                rows: list[tuple] | None = None) -> list[Bin]:
    """Casillas de ritmo (10 s/km) con la FC típica en cada una, solo sobre el terreno pedido."""
    since = since or ((today or date.today()) - timedelta(days=365))
    rows = rows if rows is not None else fetch_run_samples(db, since)
    buckets: dict[int, list[float]] = {}
    for hr, pace, _ym in terrain_samples(rows, terrain):
        buckets.setdefault(int(pace // BIN), []).append(hr)
    keys = sorted(k for k, v in buckets.items() if len(v) >= MIN_PER_BIN)
    if not keys:
        return []
    meds = [median(buckets[k]) for k in keys]
    ns = [len(buckets[k]) for k in keys]
    smooth = _isotonic_decreasing(meds, ns)
    out = []
    for k, hr, n in zip(keys, smooth, ns):
        v = sorted(buckets[k])
        out.append(Bin(pace=k * BIN + BIN / 2, hr=hr, p25=v[len(v) // 4], p75=v[(3 * len(v)) // 4], n=n))
    return out


def _confidence(n: int, extrapolated: bool) -> str:
    if extrapolated:
        return "baja"
    return "alta" if n >= 150 else "media" if n >= 50 else "baja"


def pace_to_zone(curve: list[Bin], max_hr: float, pace_s_km: float) -> dict:
    """¿En qué zona (y a qué FC) cae este ritmo para ti?"""
    if not curve:
        return {"ok": False, "reason": "sin datos suficientes de este terreno"}
    paces = [b.pace for b in curve]
    extrap = pace_s_km < paces[0] - BIN or pace_s_km > paces[-1] + BIN
    i = bisect_left(paces, pace_s_km)
    if i <= 0:
        b, hr, lo, hi = curve[0], curve[0].hr, curve[0].p25, curve[0].p75
    elif i >= len(curve):
        b, hr, lo, hi = curve[-1], curve[-1].hr, curve[-1].p25, curve[-1].p75
    else:
        a, c = curve[i - 1], curve[i]
        u = (pace_s_km - a.pace) / (c.pace - a.pace)
        b = a if u < 0.5 else c
        hr, lo, hi = (a.hr + (c.hr - a.hr) * u, a.p25 + (c.p25 - a.p25) * u, a.p75 + (c.p75 - a.p75) * u)
    notes = ["ritmo fuera del rango que has corrido: es una extrapolación"] if extrap else []
    near = [c for c in curve if abs(c.pace - pace_s_km) <= 45]
    if len(near) >= 2 and max(c.hr for c in near) - min(c.hr for c in near) < 6:
        notes.append("en este ritmo tu FC casi no cambia con el ritmo (±3 ppm): guíate por la FC, no por el ritmo")
    return {"ok": True, "pace_s_km": pace_s_km, "expected_hr": round(hr), "hr_range": [round(lo), round(hi)],
            "zone": zone_of(hr, max_hr), "confidence": _confidence(b.n, extrap), "note": "; ".join(notes) or None}


def zone_to_pace(curve: list[Bin], max_hr: float, zone: int) -> dict:
    """Rango de ritmos (s/km) en que sueles estar en esa zona. Si nunca corres en ella, lo dice."""
    if not curve or not 1 <= zone <= 5:
        return {"ok": False, "reason": "sin datos suficientes de este terreno"}
    lo_pct, hi_pct = ZONE_PCT[zone - 1]
    lo_hr, hi_hr = max_hr * lo_pct, max_hr * hi_pct

    def pace_at(hr: float) -> float | None:  # la curva baja con el ritmo: interpolar al revés
        for a, c in zip(curve, curve[1:]):
            if a.hr >= hr >= c.hr and a.hr != c.hr:
                return a.pace + (c.pace - a.pace) * (a.hr - hr) / (a.hr - c.hr)
        return None

    fast, slow = pace_at(hi_hr), pace_at(lo_hr)
    fast = fast if fast is not None else (curve[0].pace if curve[0].hr <= hi_hr else None)
    slow = slow if slow is not None else (curve[-1].pace if curve[-1].hr >= lo_hr else None)
    if fast is None or slow is None or fast >= slow:
        return {"ok": False, "reason": f"en este terreno casi no tienes datos en Z{zone} ({round(lo_hr)}–{round(hi_hr)} ppm)",
                "hr_range": [round(lo_hr), round(hi_hr)]}
    n = median(b.n for b in curve if fast - BIN <= b.pace <= slow + BIN) if any(fast - BIN <= b.pace <= slow + BIN for b in curve) else 0
    note = "rango muy amplio: para ti el ritmo no distingue bien esta zona; usa la FC" if slow - fast > 90 else None
    return {"ok": True, "zone": zone, "hr_range": [round(lo_hr), round(hi_hr)], "pace_range_s_km": [round(fast), round(slow)],
            "confidence": _confidence(int(n), False), "note": note}


def fmt_pace(sec: float) -> str:
    m, s = divmod(round(sec), 60)
    return f"{m}:{s:02d}"
