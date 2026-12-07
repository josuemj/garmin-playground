"""Predictor de tiempos de carrera: Riegel desde tus mejores marcas + ajuste por desnivel (estimaciones, con rango)."""
from __future__ import annotations

K_ROAD = 1.06  # exponente de fatiga de Riegel hasta maratón
K_ULTRA = 1.10  # más allá, la fatiga crece más rápido
FLAT_EQ_M_PER_KM = 100.0  # 100 m D+ ≈ 1 km extra de esfuerzo en plano (regla simple, trail)


def riegel(t1: float, d1: float, d2: float, k: float | None = None) -> float:
    """Tiempo para d2 a partir de t1 en d1 (mismas unidades de distancia)."""
    if k is None:
        k = K_ROAD if d2 <= 43 else K_ULTRA
    return t1 * (d2 / d1) ** k


def equivalent_km(distance_km: float, elevation_m: float) -> float:
    return distance_km + max(elevation_m, 0) / FLAT_EQ_M_PER_KM


def predict_race(best_efforts: dict[str, dict], distance_km: float, elevation_m: float = 0.0,
                 long_trails: list[dict] | None = None) -> dict:
    """best_efforts: {"5000": {"seconds":…}, …}; long_trails: [{"km","elevation_m","seconds"}] (tus trails largos reales)."""
    estimates: list[dict] = []
    eq = equivalent_km(distance_km, elevation_m)
    refs = [(float(m) / 1000, e["seconds"]) for m, e in best_efforts.items() if float(m) >= 5000]
    if refs:
        d1, t1 = min(refs, key=lambda r: abs(r[0] - min(eq, 21.1)))  # la marca más cercana (hasta la media)
        estimates.append({"method": f"Riegel desde tu mejor {d1:.1f} km, sobre {eq:.1f} km equivalentes en plano",
                          "seconds": riegel(t1, d1, eq)})
    for t in (long_trails or []):
        ref_eq = equivalent_km(t["km"], t["elevation_m"])
        if ref_eq <= 0:
            continue
        rate = t["seconds"] / ref_eq  # s por km equivalente en TU ultra real
        fatigue = (eq / ref_eq) ** (K_ULTRA - 1) if eq > ref_eq else 1.0
        estimates.append({"method": f"calibrado con tu trail de {t['km']:.0f} km / {t['elevation_m']:.0f} m D+",
                          "seconds": rate * eq * fatigue})
    if not estimates:
        return {"ok": False, "reason": "sin mejores marcas suficientes"}
    secs = sorted(e["seconds"] for e in estimates)
    mid = secs[len(secs) // 2] if len(secs) % 2 else (secs[len(secs) // 2 - 1] + secs[len(secs) // 2]) / 2
    spread = 0.08 if eq <= 21.5 else 0.12 if eq <= 43 else 0.18  # más largo = más incertidumbre
    return {"ok": True, "distance_km": distance_km, "elevation_m": elevation_m, "equivalent_km": round(eq, 1),
            "seconds": round(mid), "range_s": [round(mid * (1 - spread)), round(mid * (1 + spread))],
            "confidence": "media" if eq <= 43 else "baja", "estimates": [{**e, "seconds": round(e["seconds"])} for e in estimates],
            "note": "estimación: no incluye clima, técnica del terreno ni nutrición/gestión de la carrera"}
