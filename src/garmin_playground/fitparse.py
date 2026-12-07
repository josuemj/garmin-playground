"""Parser FIT (fitdecode): zip de Garmin → muestras por segundo y laps."""
from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass, field

import fitdecode

SEMI = 180.0 / 2**31
# En estos deportes el FIT guarda cadencia por pierna: ×2 = pasos/min
STEP_SPORTS = ("running", "walking", "hiking")


@dataclass
class ParsedFit:
    samples: list[dict] = field(default_factory=list)
    laps: list[dict] = field(default_factory=list)
    sets: list[dict] = field(default_factory=list)  # series de gym (solo las activas)
    avg_power: float | None = None


def _val(fr, *names):
    for n in names:
        if fr.has_field(n):
            v = fr.get_value(n)
            if v is not None:
                return v
    return None


def _first(v):
    """Los campos de categoría pueden llegar como lista; nos quedamos con el primer valor."""
    if isinstance(v, (list, tuple)):
        v = v[0] if v else None
    return str(v) if v is not None else None


def read_fit_bytes(zip_path) -> bytes:
    with zipfile.ZipFile(zip_path) as z:
        name = next((n for n in z.namelist() if n.lower().endswith(".fit")), z.namelist()[0])
        return z.read(name)


def parse_fit(raw: bytes, type_key: str = "") -> ParsedFit:
    double = any(s in type_key for s in STEP_SPORTS)
    out = ParsedFit()
    t0 = None
    with fitdecode.FitReader(io.BytesIO(raw)) as r:
        for fr in r:
            if fr.frame_type != fitdecode.FIT_FRAME_DATA:
                continue
            if fr.name == "record":
                ts = _val(fr, "timestamp")
                if ts is None:
                    continue
                t0 = t0 or ts
                lat, lon = _val(fr, "position_lat"), _val(fr, "position_long")
                cad = _val(fr, "cadence")
                if cad is not None and double:
                    cad = (cad + (_val(fr, "fractional_cadence") or 0)) * 2
                out.samples.append({
                    "t": int((ts - t0).total_seconds()),
                    "distance_m": _val(fr, "distance"),
                    "hr": _val(fr, "heart_rate"),
                    "speed": _val(fr, "enhanced_speed", "speed"),
                    "altitude": _val(fr, "enhanced_altitude", "altitude"),
                    "lat": lat * SEMI if lat is not None and lon is not None else None,
                    "lon": lon * SEMI if lat is not None and lon is not None else None,
                    "cadence": cad,
                    "power": _val(fr, "power", "curPower"),
                    "temperature": _val(fr, "temperature"),
                })
            elif fr.name == "lap":
                st = _val(fr, "start_time")
                cad = _val(fr, "avg_running_cadence", "avg_cadence")
                if cad is not None and double and fr.has_field("avg_running_cadence"):
                    cad *= 2
                out.laps.append({
                    "idx": len(out.laps),
                    "start_t": int((st - t0).total_seconds()) if st and t0 else None,
                    "duration_s": _val(fr, "total_timer_time"),
                    "distance_m": _val(fr, "total_distance"),
                    "avg_speed": _val(fr, "enhanced_avg_speed", "avg_speed"),
                    "max_speed": _val(fr, "enhanced_max_speed", "max_speed"),
                    "avg_hr": _val(fr, "avg_heart_rate"),
                    "max_hr": _val(fr, "max_heart_rate"),
                    "avg_cadence": cad,
                    "avg_power": _val(fr, "avg_power"),
                    "ascent_m": _val(fr, "total_ascent"),
                    "descent_m": _val(fr, "total_descent"),
                    "calories": _val(fr, "total_calories"),
                })
            elif fr.name == "set":
                if _val(fr, "set_type") not in (None, "active"):
                    continue  # descansos
                cat, sub_ = _first(_val(fr, "category")), _first(_val(fr, "category_subtype"))
                out.sets.append({
                    "idx": len(out.sets), "exercise": cat or "unknown", "subcategory": sub_,
                    "reps": _val(fr, "repetitions"), "weight_kg": _val(fr, "weight"), "duration_s": _val(fr, "duration"),
                })
            elif fr.name == "session":
                out.avg_power = _val(fr, "avg_power", "avgPower")
    return out
