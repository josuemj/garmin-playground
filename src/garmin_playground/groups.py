"""Enfoques de entrenamiento: agrupan tipos de actividad de Garmin. Fuente única (el frontend los pide por API)."""

GROUPS = [
    {"key": "running", "label": "Running",
     "types": ["running", "trail_running", "treadmill_running"]},
    {"key": "walking", "label": "Caminata y senderismo",
     "types": ["walking", "hiking"]},
    {"key": "cycling", "label": "Ciclismo",
     "types": ["cycling", "indoor_cycling", "mountain_biking"]},
    {"key": "other", "label": "Otros",
     "types": ["strength_training", "indoor_cardio", "elliptical", "open_water_swimming",
               "stop_watch", "fitness_equipment", "basketball"]},
]


def group_types(key: str) -> list[str] | None:
    return next((g["types"] for g in GROUPS if g["key"] == key), None)
