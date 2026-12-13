"""Trae UNA actividad de Garmin por id (si es del atleta) y la deja en data/ + DB, igual que un sync."""
from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from ..client import GarminError, GarminHTTPError
from ..ingest import IngestReport, ingest_activity
from ..models import Activity
from ..store import Store


def import_activity(db: Session, store: Store, client, activity_id: int) -> dict:
    """Respeta la pausa de 3-5 s del cliente (≈3 llamadas: detalle, lista del día, FIT). Solo lectura en Garmin."""
    if db.get(Activity, activity_id):
        return {"already_in_db": True, "activity_id": activity_id}
    try:
        details = client.activity_details(activity_id)
    except GarminHTTPError:
        return {"error": "Garmin no devolvió esa actividad: no existe o no es de este atleta (la API personal solo da datos propios)"}
    start = ((details or {}).get("summaryDTO") or {}).get("startTimeLocal")
    if not details or not start:
        return {"error": "Garmin devolvió la actividad sin fecha; no se puede importar"}
    day = date.fromisoformat(start[:10])
    summary = next((a for a in client.iter_activities(day, day) if int(a["activityId"]) == activity_id), None)
    if summary is None:
        return {"error": "la actividad existe pero no aparece en la lista de Garmin de ese día; no se puede importar"}
    store.save_summary(summary)
    store.save_details(activity_id, details)
    try:
        fit = client.download_fit(activity_id)
    except GarminError:
        fit = None
    if fit:
        store.save_fit(activity_id, fit)
    ingest_activity(db, store, summary, IngestReport())
    db.commit()
    a = db.get(Activity, activity_id)
    return {"imported": True, "activity_id": activity_id, "date": a.start_time.date().isoformat(), "type": a.type_key,
            "km": round((a.distance_m or 0) / 1000, 2), "has_samples": a.has_samples,
            "next": "ya está en la base: usa get_activity_detail para analizarla"}
