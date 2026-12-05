"""API FastAPI: única puerta del frontend a los datos."""
from datetime import date, datetime, timedelta
from typing import Annotated, Callable, Literal

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, sessionmaker

from .. import config
from ..db import fold, make_engine, make_session_factory, migrate
from ..groups import GROUPS, group_types
from ..models import Activity, Lap, Sample, Weight
from ..store import Store
from .sync_job import SyncJob, default_client

SAMPLE_FIELDS = ("distance_m", "hr", "speed", "altitude", "lat", "lon", "cadence", "power", "temperature")


def activity_dict(a: Activity) -> dict:
    return {c.name: (getattr(a, c.name).isoformat() if isinstance(getattr(a, c.name), datetime)
                     else getattr(a, c.name)) for c in Activity.__table__.columns}


def apply_filters(stmt, types=None, group=None, date_from=None, date_to=None, min_km=None, max_km=None,
                  min_elev=None, max_elev=None, q=None):
    """Filtros compartidos por la lista, el resumen y las series mensuales."""
    wanted = [t for x in (types or []) for t in x.split(",") if t]
    if not wanted and group:
        wanted = group_types(group) or []
        if not wanted:
            raise HTTPException(404, "Grupo desconocido")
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


def lap_dict(lap: Lap) -> dict:
    return {c.name: getattr(lap, c.name) for c in Lap.__table__.columns if c.name != "activity_id"}


def create_app(sessions: "sessionmaker[Session] | None" = None, store: "Store | None" = None,
               client_factory: Callable = default_client) -> FastAPI:
    if sessions is None:
        engine = make_engine()
        migrate(engine)  # idempotente: crea la DB vacía si aún no existe
        sessions = make_session_factory(engine)
    store = store or Store(config.DATA_DIR)
    job = SyncJob(sessions, store, client_factory)
    app = FastAPI(title="garmin-playground")
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                       allow_methods=["*"], allow_headers=["*"])

    def get_session():
        with sessions() as s:
            yield s

    Db = Annotated[Session, Depends(get_session)]

    @app.get("/api/health")
    def health(db: Db):
        first, last = db.execute(select(func.min(Activity.start_time), func.max(Activity.start_time))).one()
        return {"ok": True, "activities": db.scalar(select(func.count()).select_from(Activity)),
                "first": first.date().isoformat() if first else None, "last": last.date().isoformat() if last else None}

    @app.get("/api/groups")
    def groups(db: Db):
        counts = dict(db.execute(select(Activity.type_key, func.count()).group_by(Activity.type_key)).all())
        return [{**g, "count": sum(counts.get(t, 0) for t in g["types"])} for g in GROUPS]

    @app.get("/api/types")
    def types(db: Db):
        rows = db.execute(select(Activity.type_key, func.count()).group_by(Activity.type_key)
                          .order_by(func.count().desc())).all()
        return [{"type_key": k, "count": n} for k, n in rows]

    @app.get("/api/activities")
    def list_activities(
        db: Db,
        type: Annotated[list[str] | None, Query()] = None,
        date_from: date | None = None, date_to: date | None = None,
        min_km: float | None = None, max_km: float | None = None,
        min_elev: float | None = None, max_elev: float | None = None, group: str | None = None,
        q: Annotated[str | None, Query(max_length=100)] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0,
    ):
        stmt = apply_filters(select(Activity), type, group, date_from, date_to, min_km, max_km, min_elev, max_elev, q)
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = db.scalars(stmt.order_by(Activity.start_time.desc()).limit(limit).offset(offset)).all()
        return {"total": total, "limit": limit, "offset": offset, "items": [activity_dict(a) for a in rows]}

    @app.get("/api/activities/{activity_id}")
    def get_activity(activity_id: int, db: Db):
        a = db.get(Activity, activity_id)
        if not a:
            raise HTTPException(404, "Actividad no encontrada")
        laps = db.scalars(select(Lap).where(Lap.activity_id == activity_id).order_by(Lap.idx)).all()
        return {**activity_dict(a), "laps": [lap_dict(x) for x in laps]}

    @app.get("/api/activities/{activity_id}/samples")
    def get_samples(activity_id: int, db: Db, max_points: Annotated[int, Query(ge=10, le=5000)] = 1000):
        if not db.get(Activity, activity_id):
            raise HTTPException(404, "Actividad no encontrada")
        rows = db.scalars(select(Sample).where(Sample.activity_id == activity_id).order_by(Sample.t)).all()
        n = len(rows)
        if n > max_points:  # índices equiespaciados, siempre incluye primero y último
            idx = sorted({round(i * (n - 1) / (max_points - 1)) for i in range(max_points)})
            rows = [rows[i] for i in idx]
        out = {"count": n, "returned": len(rows), "t": [r.t for r in rows]}
        for f in SAMPLE_FIELDS:
            col = [getattr(r, f) for r in rows]
            out[f] = col if any(v is not None for v in col) else None  # series ausente → null
        return out

    @app.get("/api/stats/weekly")
    def weekly(db: Db, weeks: Annotated[int, Query(ge=1, le=156)] = 26,
               type: Annotated[list[str] | None, Query()] = None, group: str | None = None):
        today = date.today()
        this_monday = today - timedelta(days=today.weekday())
        first = this_monday - timedelta(weeks=weeks - 1)
        q = select(Activity).where(Activity.start_time >= datetime.combine(first, datetime.min.time()))
        q = apply_filters(q, type, group)
        buckets = {first + timedelta(weeks=i): {"week_start": (first + timedelta(weeks=i)).isoformat(),
                                                 "km": 0.0, "elevation_m": 0.0, "seconds": 0.0, "sessions": 0}
                   for i in range(weeks)}
        for a in db.scalars(q):
            d = a.start_time.date()
            b = buckets.get(d - timedelta(days=d.weekday()))
            if b:
                b["km"] += (a.distance_m or 0) / 1000
                b["elevation_m"] += a.elevation_gain_m or 0
                b["seconds"] += a.duration_s or 0
                b["sessions"] += 1
        return [{**b, "km": round(b["km"], 2), "elevation_m": round(b["elevation_m"]),
                 "seconds": round(b["seconds"])} for b in buckets.values()]

    @app.get("/api/stats/summary")
    def summary(db: Db, type: Annotated[list[str] | None, Query()] = None, group: str | None = None,
                date_from: date | None = None, date_to: date | None = None,
                min_km: float | None = None, max_km: float | None = None,
                min_elev: float | None = None, max_elev: float | None = None):
        rows = db.scalars(apply_filters(select(Activity), type, group, date_from, date_to, min_km, max_km,
                                        min_elev, max_elev)).all()
        km = sum((a.distance_m or 0) for a in rows) / 1000
        secs = sum((a.duration_s or 0) for a in rows)
        hr_w = sum((a.avg_hr or 0) * (a.duration_s or 0) for a in rows if a.avg_hr)
        hr_t = sum((a.duration_s or 0) for a in rows if a.avg_hr)
        moving = sum((a.duration_s or 0) for a in rows if a.distance_m)  # tiempo de las que tienen distancia
        by_type: dict[str, dict] = {}
        for a in rows:
            t = by_type.setdefault(a.type_key, {"type_key": a.type_key, "sessions": 0, "km": 0.0, "seconds": 0.0})
            t["sessions"] += 1
            t["km"] += (a.distance_m or 0) / 1000
            t["seconds"] += a.duration_s or 0
        return {
            "sessions": len(rows), "km": round(km, 2), "seconds": round(secs),
            "elevation_m": round(sum((a.elevation_gain_m or 0) for a in rows)),
            "avg_speed": (km * 1000 / moving) if moving and km else None,  # m/s ponderado por tiempo
            "avg_hr": (hr_w / hr_t) if hr_t else None,
            "longest_km": round(max(((a.distance_m or 0) for a in rows), default=0) / 1000, 2),
            "by_type": sorted(({**t, "km": round(t["km"], 2), "seconds": round(t["seconds"])} for t in by_type.values()),
                              key=lambda t: -t["sessions"]),
        }

    @app.get("/api/stats/monthly")
    def monthly(db: Db, type: Annotated[list[str] | None, Query()] = None, group: str | None = None,
                date_from: date | None = None, date_to: date | None = None,
                min_km: float | None = None, max_km: float | None = None,
                min_elev: float | None = None, max_elev: float | None = None):
        rows = db.scalars(apply_filters(select(Activity), type, group, date_from, date_to, min_km, max_km,
                                        min_elev, max_elev)).all()
        first, last = date_from, date_to or date.today()
        if not first:
            first = min((a.start_time.date() for a in rows), default=last)
        buckets: dict[str, dict] = {}
        y, m = first.year, first.month
        while (y, m) <= (last.year, last.month):
            k = f"{y}-{m:02d}"
            buckets[k] = {"month": k, "km": 0.0, "elevation_m": 0.0, "seconds": 0.0, "sessions": 0}
            y, m = (y + 1, 1) if m == 12 else (y, m + 1)
        for a in rows:
            b = buckets.get(a.start_time.strftime("%Y-%m"))
            if b:
                b["km"] += (a.distance_m or 0) / 1000
                b["elevation_m"] += a.elevation_gain_m or 0
                b["seconds"] += a.duration_s or 0
                b["sessions"] += 1
        return [{**b, "km": round(b["km"], 2), "elevation_m": round(b["elevation_m"]), "seconds": round(b["seconds"])}
                for b in buckets.values()]

    @app.get("/api/stats/series")
    def series(db: Db, granularity: Literal["week", "month", "year"] = "week",
               type: Annotated[list[str] | None, Query()] = None, group: str | None = None,
               date_from: date | None = None, date_to: date | None = None,
               min_km: float | None = None, max_km: float | None = None,
               min_elev: float | None = None, max_elev: float | None = None):
        """Volumen por semana (lunes), mes o año. Sin date_from: semanas = últimas 26; mes/año = todo."""
        last = date_to or date.today()
        if not date_from and granularity == "week":
            date_from = last - timedelta(days=last.weekday()) - timedelta(weeks=25)
        rows = db.scalars(apply_filters(select(Activity), type, group, date_from, date_to, min_km, max_km,
                                        min_elev, max_elev)).all()
        first = date_from or min((a.start_time.date() for a in rows), default=last)

        def start_of(d: date) -> date:
            if granularity == "week":
                return d - timedelta(days=d.weekday())
            return date(d.year, d.month if granularity == "month" else 1, 1)

        def step(d: date) -> date:
            if granularity == "week":
                return d + timedelta(weeks=1)
            if granularity == "year":
                return date(d.year + 1, 1, 1)
            return date(d.year + (d.month == 12), d.month % 12 + 1, 1)

        buckets: dict[date, dict] = {}
        cur, end = start_of(first), start_of(last)
        while cur <= end:
            buckets[cur] = {"start": cur.isoformat(), "km": 0.0, "elevation_m": 0.0, "seconds": 0.0, "sessions": 0}
            cur = step(cur)
        for a in rows:
            b = buckets.get(start_of(a.start_time.date()))
            if b:
                b["km"] += (a.distance_m or 0) / 1000
                b["elevation_m"] += a.elevation_gain_m or 0
                b["seconds"] += a.duration_s or 0
                b["sessions"] += 1
        return [{**b, "km": round(b["km"], 2), "elevation_m": round(b["elevation_m"]), "seconds": round(b["seconds"])}
                for b in buckets.values()]

    @app.get("/api/weight")
    def get_weight(db: Db, date_from: date | None = None, date_to: date | None = None):
        q = select(Weight).order_by(Weight.day)
        if date_from:
            q = q.where(Weight.day >= date_from)
        if date_to:
            q = q.where(Weight.day <= date_to)
        return [{"day": w.day.isoformat(), "kg": w.kg} for w in db.scalars(q)]

    @app.post("/api/sync", status_code=202)
    def start_sync():
        started = job.start()
        return {"started": started, **job.as_dict()}

    @app.get("/api/sync")
    def sync_status():
        return job.as_dict()

    # Frontend compilado (web/dist): lo sirve la misma API para abrir todo en :8000
    dist = config.ROOT / "web" / "dist"
    if (dist / "index.html").exists():
        if (dist / "assets").exists():
            app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path.startswith("api/"):
                raise HTTPException(404, "Not Found")
            f = (dist / path).resolve()
            if path and dist in f.parents and f.is_file():  # favicon, etc.
                return FileResponse(f)
            return FileResponse(dist / "index.html")  # rutas de React Router

    return app
