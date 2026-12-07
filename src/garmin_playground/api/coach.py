"""Rutas del coach. Sin LLM todavía: capacidad, perfil y calculadoras determinísticas (las mismas que usará el agente)."""
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, sessionmaker

from ..coach import analytics, pace_zones
from ..coach.db import AthleteProfile
from ..coach.predict import predict_race


class ProfileIn(BaseModel):
    max_hr: int | None = Field(None, ge=120, le=230)
    resting_hr: int | None = Field(None, ge=25, le=100)
    notes: str | None = Field(None, max_length=2000)


def _profile(cdb: Session) -> AthleteProfile:
    p = cdb.get(AthleteProfile, 1)
    if p is None:
        p = AthleteProfile(id=1)
        cdb.add(p)
        cdb.commit()
    return p


def profile_dict(p: AthleteProfile) -> dict:
    return {"max_hr": p.max_hr, "resting_hr": p.resting_hr, "notes": p.notes, "extra": p.extra or {}}


def build_router(sessions: sessionmaker[Session], coach_sessions: sessionmaker[Session]) -> APIRouter:
    r = APIRouter(prefix="/api/coach")

    def get_db():
        with sessions() as s:
            yield s

    def get_cdb():
        with coach_sessions() as s:
            yield s

    Db = Annotated[Session, Depends(get_db)]
    Cdb = Annotated[Session, Depends(get_cdb)]

    @r.get("/snapshot")
    def snapshot(db: Db, cdb: Cdb):
        return analytics.snapshot(db, _profile(cdb).max_hr)

    @r.get("/profile")
    def get_profile(cdb: Cdb):
        return profile_dict(_profile(cdb))

    @r.put("/profile")
    def put_profile(body: ProfileIn, cdb: Cdb):
        p = _profile(cdb)
        p.max_hr, p.resting_hr, p.notes = body.max_hr, body.resting_hr, body.notes
        cdb.commit()
        return profile_dict(p)

    def _max_hr(db: Session, cdb: Session) -> float:
        return _profile(cdb).max_hr or analytics.hr_profile(db, date.today(), None)["max_hr_used"]

    @r.get("/pace-to-zone")
    def pace_to_zone(db: Db, cdb: Cdb, pace_s_km: Annotated[float, Query(ge=150, le=1500)],
                     terrain: Annotated[str, Query(pattern="^(flat|uphill)$")] = "flat"):
        res = pace_zones.pace_to_zone(analytics.curves(db)[terrain], _max_hr(db, cdb), pace_s_km)
        return {**res, "terrain": terrain, "pace": pace_zones.fmt_pace(pace_s_km)}

    @r.get("/zone-to-pace")
    def zone_to_pace(db: Db, cdb: Cdb, zone: Annotated[int, Query(ge=1, le=5)],
                     terrain: Annotated[str, Query(pattern="^(flat|uphill)$")] = "flat"):
        res = pace_zones.zone_to_pace(analytics.curves(db)[terrain], _max_hr(db, cdb), zone)
        if res.get("ok"):
            res["pace_range"] = [pace_zones.fmt_pace(x) for x in res["pace_range_s_km"]]
        return {**res, "terrain": terrain}

    @r.get("/predict")
    def predict(db: Db, distance_km: Annotated[float, Query(gt=0, le=500)], elevation_m: Annotated[float, Query(ge=0, le=20000)] = 0):
        res = predict_race(analytics.best_efforts(db), distance_km, elevation_m, analytics.records(db)["long_trails"])
        if not res.get("ok"):
            raise HTTPException(422, res.get("reason", "sin datos"))
        return res

    return r
