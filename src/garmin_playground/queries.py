"""Filtros de actividades compartidos por la API y las herramientas del coach."""
from datetime import datetime, timedelta

from sqlalchemy import func, or_

from .db import fold
from .groups import group_types
from .models import Activity


class UnknownGroup(ValueError):
    pass


def apply_filters(stmt, types=None, group=None, date_from=None, date_to=None, min_km=None, max_km=None,
                  min_elev=None, max_elev=None, q=None):
    """Filtros compartidos por la lista, el resumen y las series mensuales."""
    wanted = [t for x in (types or []) for t in x.split(",") if t]
    if not wanted and group:
        wanted = group_types(group) or []
        if not wanted:
            raise UnknownGroup(group)
    if wanted:
        stmt = stmt.where(Activity.type_key.in_(wanted))
    if q and q.strip():
        # cada palabra debe aparecer en nombre, lugar o tipo (sin mayúsculas ni acentos)
        for word in (fold(q) or "").split():
            like = f"%{word.replace('%', '')}%"
            stmt = stmt.where(or_(func.fold(Activity.name).like(like),
                                  func.fold(Activity.location_name).like(like),
                                  func.fold(func.replace(Activity.type_key, "_", " ")).like(like)))
    if date_from:
        stmt = stmt.where(Activity.start_time >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        stmt = stmt.where(Activity.start_time < datetime.combine(date_to + timedelta(days=1), datetime.min.time()))
    for col, lo, hi, k in ((Activity.distance_m, min_km, max_km, 1000), (Activity.elevation_gain_m, min_elev, max_elev, 1)):
        if lo is not None:
            stmt = stmt.where(col >= lo * k)
        if hi is not None:
            stmt = stmt.where(col <= hi * k)
    return stmt
