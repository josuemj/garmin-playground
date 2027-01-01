"""Herramientas (solo lectura) que el entrenador puede llamar. Todo número sale de aquí, no del modelo."""
from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..client import GarminError
from ..models import Activity, Weight
from ..queries import UnknownGroup, apply_filters
from ..stats import summarize
from . import activity, analytics, pace_zones
from .db import AthleteProfile, Upload
from . import gpx as gpxlib
from .predict import predict_race

MAX_RESULT_CHARS = 14000


@dataclass
class ToolCtx:
    db: Session  # DB principal (Garmin)
    cdb: Session  # DB del coach
    today: date
    uploads_dir: Path | None = None
    importer: Callable[[Session, int], dict] | None = None  # trae una actividad de Garmin por id


def _tool(name: str, description: str, properties: dict | None = None, required: list[str] | None = None) -> dict:
    return {"name": name, "description": description,
            "input_schema": {"type": "object", "properties": properties or {}, "required": required or [], "additionalProperties": False}}


_FILTERS = {
    "group": {"type": "string", "enum": ["running", "walking", "cycling", "other"], "description": "Enfoque: running (correr, trail y cinta), walking (caminata y senderismo, aparte de correr), cycling u other (fuerza, cardio…)"},
    "type": {"type": "string", "description": "Tipo exacto de Garmin, p. ej. trail_running, strength_training, treadmill_running"},
    "date_from": {"type": "string", "description": "YYYY-MM-DD"}, "date_to": {"type": "string", "description": "YYYY-MM-DD"},
}

TOOLS: list[dict] = [
    _tool("get_athlete_snapshot", "Foto completa de la capacidad actual: frescura de datos, volumen y rampa de carrera, constancia, récords, mejores marcas, "
          "zonas de FC y distribución, eficiencia aeróbica, caminatas y senderismo (aparte, no suman al volumen de carrera), gym, peso y predicciones en plano. "
          "Llámala primero para cualquier análisis o plan."),
    _tool("get_activities", "Lista actividades recientes con filtros (más nuevas primero). Úsala para ver sesiones concretas.",
          {**_FILTERS, "min_km": {"type": "number"}, "min_elev": {"type": "number", "description": "desnivel positivo mínimo (m)"},
           "q": {"type": "string", "description": "texto en nombre o lugar"}, "limit": {"type": "integer", "description": "máx. 40, por defecto 15"}}),
    _tool("get_activity_detail", "Análisis fino de UNA actividad (usa el id de get_activities): minutos en cada zona de FC, parciales por km (o 5 km en bici), "
          "deriva de FC entre la primera y la segunda mitad, potencia (media, normalizada, VI), vueltas y actividades parecidas anteriores para comparar. "
          "Úsala SIEMPRE antes de valorar una sesión concreta; la media sola no basta.",
          {"activity_id": {"type": "integer"}}, ["activity_id"]),
    _tool("import_activity", "Trae de Garmin UNA actividad por su id (el número al final de un enlace connect.garmin.com/.../activity/<id>) y la guarda en la base. "
          "Úsala solo si get_activity_detail dice que no existe en la base. Tarda ~15 s y solo funciona con actividades del propio atleta. "
          "Después analízala con get_activity_detail.",
          {"activity_id": {"type": "integer"}}, ["activity_id"]),
    _tool("get_period_summary", "Totales de un periodo (sesiones, km, desnivel, tiempo, ritmo/FC medios, desglose por tipo). Sirve para comparar semanas o meses.",
          {**_FILTERS}, ["date_from", "date_to"]),
    _tool("get_gym_sessions", "Últimos entrenos de gym con series y repeticiones por ejercicio. El reloj NO guarda el peso levantado.",
          {"limit": {"type": "integer", "description": "máx. 20, por defecto 6"}}),
    _tool("get_weight_history", "Registros de peso corporal (kg) de los últimos N días.", {"days": {"type": "integer", "description": "por defecto 120"}}),
    _tool("pace_to_zone", "Dado un ritmo (p. ej. '5:30' por km), devuelve FC esperada y zona según las muestras reales del atleta. Incluye notas de confianza.",
          {"pace": {"type": "string", "description": "mm:ss por km, p. ej. 5:30"}, "terrain": {"type": "string", "enum": ["flat", "uphill"], "description": "flat (±2%) o uphill (5-15%)"}}, ["pace"]),
    _tool("zone_to_pace", "Dada una zona de FC (1-5), devuelve el rango de ritmos en que el atleta suele estar en ella, o dice que casi no tiene datos.",
          {"zone": {"type": "integer", "minimum": 1, "maximum": 5}, "terrain": {"type": "string", "enum": ["flat", "uphill"]}}, ["zone"]),
    _tool("predict_race", "Estima el tiempo de una carrera (Riegel + desnivel, calibrado con sus trails largos). Es una estimación con rango, sin clima ni nutrición.",
          {"distance_km": {"type": "number"}, "elevation_m": {"type": "number", "description": "desnivel positivo total, 0 si es plano"}}, ["distance_km"]),
    _tool("analyze_route", "Analiza un GPX adjunto (usa el id del marcador [adjunto gpx id=…]): distancia, desnivel, subidas y bajadas clave, reparto por pendiente, "
          "puntos de ruta y una predicción de tiempo con el historial del atleta. Úsala siempre que el atleta adjunte un GPX.",
          {"upload_id": {"type": "string", "description": "id de 12 caracteres del adjunto"}}, ["upload_id"]),
    _tool("get_route_segment", "Zoom en un tramo de un GPX adjunto: perfil km/altitud/pendiente a la resolución pedida, desnivel del tramo, pendiente máxima y "
          "avituallamientos dentro. Úsala para inspeccionar subidas, bajadas técnicas o cualquier parte de la carrera que quieras evaluar a fondo.",
          {"upload_id": {"type": "string"}, "start_km": {"type": "number"}, "end_km": {"type": "number"},
           "resolution_m": {"type": "integer", "description": "paso del perfil en metros (20-2000, por defecto 250)"}}, ["upload_id", "start_km", "end_km"]),
    _tool("get_profile", "Perfil guardado del atleta: FC máx./reposo y notas. Puede estar vacío."),
]
TOOL_NAMES = {t["name"] for t in TOOLS}


def _date(v: str | None) -> date | None:
    return date.fromisoformat(v) if v else None


def _pace_secs(text: str) -> float:
    m = re.fullmatch(r"\s*(\d{1,2})(?:[:'](\d{1,2}))?\s*", str(text))
    if not m:
        raise ValueError("ritmo inválido; usa mm:ss por km, p. ej. 5:30")
    s = int(m.group(1)) * 60 + int(m.group(2) or 0)
    if not 150 <= s <= 1500:
        raise ValueError("ritmo fuera de rango (2:30–25:00 por km)")
    return float(s)


def _max_hr(ctx: ToolCtx) -> float:
    p = ctx.cdb.get(AthleteProfile, 1)
    return (p.max_hr if p and p.max_hr else None) or analytics.hr_profile(ctx.db, ctx.today, None)["max_hr_used"]


def _row(a: Activity) -> dict:
    speed = a.avg_speed or 0
    return {"id": a.id, "date": a.start_time.date().isoformat(), "type": a.type_key, "name": a.name,
            "km": round((a.distance_m or 0) / 1000, 2), "elev_m": round(a.elevation_gain_m or 0), "minutes": round((a.duration_s or 0) / 60),
            "avg_hr": round(a.avg_hr) if a.avg_hr else None, "max_hr": round(a.max_hr) if a.max_hr else None,
            "pace_min_km": pace_zones.fmt_pace(1000 / speed) if speed > 0.5 and a.distance_m else None}


def execute(name: str, args: dict, ctx: ToolCtx) -> dict:
    """Ejecuta una herramienta y devuelve un dict serializable. Los errores se devuelven como {"error": ...}."""
    if name not in TOOL_NAMES:
        return {"error": f"herramienta desconocida: {name}"}
    try:
        if name == "get_athlete_snapshot":
            p = ctx.cdb.get(AthleteProfile, 1)
            return analytics.snapshot(ctx.db, p.max_hr if p else None, ctx.today)
        if name == "get_activities":
            q = apply_filters(select(Activity), [args["type"]] if args.get("type") else None, args.get("group"), _date(args.get("date_from")),
                              _date(args.get("date_to")), args.get("min_km"), None, args.get("min_elev"), None, args.get("q"))
            rows = ctx.db.scalars(q.order_by(Activity.start_time.desc()).limit(min(int(args.get("limit") or 15), 40))).all()
            return {"count": len(rows), "activities": [_row(a) for a in rows]}
        if name == "get_activity_detail":
            return activity.activity_detail(ctx.db, int(args["activity_id"]), _max_hr(ctx))
        if name == "import_activity":
            if ctx.importer is None:
                return {"error": "importar desde Garmin no está disponible en este contexto"}
            return ctx.importer(ctx.db, int(args["activity_id"]))
        if name == "get_period_summary":
            q = apply_filters(select(Activity), [args["type"]] if args.get("type") else None, args.get("group"), _date(args["date_from"]), _date(args["date_to"]))
            s = summarize(ctx.db.scalars(q).all())
            s["avg_pace_min_km"] = pace_zones.fmt_pace(1000 / s["avg_speed"]) if s["avg_speed"] else None
            return s
        if name == "get_gym_sessions":
            return {"sessions": analytics.gym_sessions(ctx.db, min(int(args.get("limit") or 6), 20)),
                    "note": "el reloj no guarda el peso levantado; pregunta al atleta sus cargas de trabajo"}
        if name == "get_weight_history":
            since = ctx.today - timedelta(days=int(args.get("days") or 120))
            return {"records": [{"day": d.isoformat(), "kg": kg} for d, kg in ctx.db.execute(select(Weight.day, Weight.kg).where(Weight.day >= since).order_by(Weight.day))]}
        if name == "pace_to_zone":
            terrain = args.get("terrain") or "flat"
            pace = _pace_secs(args["pace"])
            return {**pace_zones.pace_to_zone(analytics.curves(ctx.db, ctx.today)[terrain], _max_hr(ctx), pace), "terrain": terrain, "pace": pace_zones.fmt_pace(pace)}
        if name == "zone_to_pace":
            terrain = args.get("terrain") or "flat"
            res = pace_zones.zone_to_pace(analytics.curves(ctx.db, ctx.today)[terrain], _max_hr(ctx), int(args["zone"]))
            if res.get("ok"):
                res["pace_range"] = [pace_zones.fmt_pace(x) for x in res["pace_range_s_km"]]
            return {**res, "terrain": terrain}
        if name == "predict_race":
            res = predict_race(analytics.best_efforts(ctx.db), float(args["distance_km"]), float(args.get("elevation_m") or 0), analytics.records(ctx.db)["long_trails"])
            if res.get("ok"):
                res["hms"] = _hms(res["seconds"]); res["range_hms"] = [_hms(x) for x in res["range_s"]]
            return res
        if name == "analyze_route":
            up = ctx.cdb.get(Upload, str(args["upload_id"]))
            if up is None or up.kind != "gpx" or ctx.uploads_dir is None:
                return {"error": "adjunto GPX no encontrado"}
            route = gpxlib.analyze((ctx.uploads_dir / up.path).read_bytes(), up.name)
            out: dict = {"route": route}
            if route.get("has_elevation"):
                rec = analytics.records(ctx.db)
                pred = predict_race(analytics.best_efforts(ctx.db), route["distance_km"], route["elevation_gain_garmin_equiv_m"], rec["long_trails"])
                if pred.get("ok"):
                    pred["hms"] = _hms(pred["seconds"]); pred["range_hms"] = [_hms(x) for x in pred["range_s"]]
                out["prediction"] = pred
                lt = rec["long_trails"]
                out["athlete_reference"] = {"longest_trail": rec["longest_trail"], "long_trails": lt,
                                            "dplus_per_km_of_long_trails": [round(t["elevation_m"] / t["km"], 1) for t in lt if t["km"]],
                                            "max_weekly_elevation": rec["max_weekly_elevation"]}
            return out
        if name == "get_route_segment":
            up = ctx.cdb.get(Upload, str(args["upload_id"]))
            if up is None or up.kind != "gpx" or ctx.uploads_dir is None:
                return {"error": "adjunto GPX no encontrado"}
            return gpxlib.segment((ctx.uploads_dir / up.path).read_bytes(), float(args["start_km"]), float(args["end_km"]), int(args.get("resolution_m") or 250))
        if name == "get_profile":
            p = ctx.cdb.get(AthleteProfile, 1)
            return {"max_hr": p.max_hr, "resting_hr": p.resting_hr, "notes": p.notes, "extra": p.extra or {}} if p else {"empty": True}
    except gpxlib.GpxError as e:
        return {"error": str(e)}
    except UnknownGroup:
        return {"error": "grupo desconocido (usa running, cycling u other)"}
    except GarminError as e:
        return {"error": f"Garmin: {str(e)[:150]}"}
    except (KeyError, ValueError, TypeError) as e:
        return {"error": f"argumentos inválidos: {str(e)[:150]}"}
    return {"error": "sin implementar"}


def _hms(s: float) -> str:
    h, rem = divmod(round(s), 3600)
    return f"{h}:{rem // 60:02d}:{rem % 60:02d}"


def to_result_text(result: dict) -> str:
    """JSON compacto con tope de tamaño (el contexto se paga en cada turno)."""
    text = json.dumps(result, ensure_ascii=False, default=str, separators=(",", ":"))
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + '…[resultado truncado: pide un periodo o filtro más acotado]'
    return text
