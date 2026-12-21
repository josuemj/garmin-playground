"""Rangos de las zonas de FC del reloj (los mismos con los que Garmin calcula el tiempo por zona)."""
from __future__ import annotations


def parse_hr_zones(raw: list | None) -> dict | None:
    """`/heartRateZones/v2` → {"max_hr", "zones": [{zone, min_bpm, max_bpm}]}. Prefiere el perfil DEFAULT."""
    if not raw:
        return None
    entry = next((e for e in raw if e.get("sport") == "DEFAULT"), raw[0])
    floors = [entry.get(f"zone{i}Floor") for i in range(1, 6)]
    top = entry.get("maxHeartRateUsed")
    if None in floors or top is None:
        return None
    zones = [{"zone": i + 1, "min_bpm": floors[i], "max_bpm": (floors[i + 1] - 1) if i < 4 else top} for i in range(5)]
    return {"max_hr": top, "zones": zones}
