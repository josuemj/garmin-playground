from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select

from garmin_playground import cli, config
from garmin_playground.api.app import create_app
from garmin_playground.coach import analytics, pace_zones
from garmin_playground.coach.db import AthleteProfile, make_coach_engine, make_coach_sessions, migrate_coach
from garmin_playground.coach.predict import predict_race, riegel
from garmin_playground.db import make_engine, make_session_factory
from garmin_playground.ingest import _best_splits
from garmin_playground.models import Activity, Base, GymSet, Sample, Weight
from garmin_playground.store import Store

TODAY = date(2026, 12, 6)  # domingo


def act(i, day, type_key="running", km=10, elev=100, secs=3000, hr=None, zones=None, splits=None):
    return dict(id=i, name=f"A{i}", type_key=type_key, start_time=datetime.fromisoformat(f"{day}T07:00:00"), distance_m=km * 1000,
                elevation_gain_m=elev, duration_s=secs, avg_hr=hr, max_hr=hr, hr_zones_s=zones, best_splits=splits,
                has_samples=False, has_gps=False)


@pytest.fixture
def db(tmp_path):
    engine = make_engine("sqlite:///" + str(tmp_path / "m.db"))
    Base.metadata.create_all(engine)
    S = make_session_factory(engine)
    with S() as s:
        rows = [act(1, "2026-11-02", km=10), act(2, "2026-11-09", km=10), act(3, "2026-11-16", km=10), act(4, "2026-11-23", km=10),  # 4 sem previas: 40 km
                act(5, "2026-10-05", km=5), act(6, "2026-10-12", km=5), act(7, "2026-10-19", km=5), act(8, "2026-10-26", km=5),  # 20 km
                act(9, "2026-11-30", km=20, elev=900, hr=170, zones=[600, 1200, 1800, 600, 60]),  # semana en curso (parcial)
                act(10, "2026-03-01", km=21.1, secs=7200, splits={"5000": 1500.0, "10000": 3100.0, "21098": 6900.0}),
                act(11, "2026-02-01", "trail_running", km=60, elev=3500, secs=36000, hr=150),
                act(12, "2026-11-25", "strength_training", km=0, elev=0, secs=3000),
                act(13, "2026-11-27", "strength_training", km=0, elev=0, secs=3000)]
        s.execute(insert(Activity), rows)
        s.execute(insert(GymSet), [dict(activity_id=12, idx=0, exercise="squat", reps=10), dict(activity_id=12, idx=1, exercise="unknown", reps=8),
                                   dict(activity_id=13, idx=0, exercise="squat", reps=12, weight_kg=60.0), dict(activity_id=13, idx=1, exercise="deadlift", reps=8)])
        s.execute(insert(Weight), [dict(day=date(2026, 9, 1), kg=92.0), dict(day=date(2026, 11, 20), kg=91.0), dict(day=date(2026, 12, 3), kg=90.5)])
        s.commit()
    with S() as s:
        yield s


def test_volume_ramp_and_current_week(db):
    v = analytics.volume(db, TODAY)
    assert v["avg_km_4w"] == 10.0 and v["ramp_pct_4w_vs_prev4"] == 100  # 10/sem vs 5/sem
    assert v["current_week_so_far"]["km"] == 20.0 and v["current_week_so_far"]["sessions"] == 1
    assert len(v["weeks"]) == 12


def test_walking_is_apart_from_running_but_hiking_counts_for_vertical(db):
    before = (analytics.volume(db, TODAY), analytics.consistency(db, TODAY), analytics.hr_profile(db, TODAY, None)["zone_time_pct_12w"])
    db.execute(insert(Activity), [act(20, "2026-11-23", "walking", km=8, elev=50, secs=6000, zones=[6000, 0, 0, 0, 0]),
                                  act(21, "2026-11-24", "walking", km=4, elev=10, secs=3000, zones=[3000, 0, 0, 0, 0]),
                                  act(22, "2026-11-14", "hiking", km=12, elev=4200, secs=18000)])
    db.commit()
    after = (analytics.volume(db, TODAY), analytics.consistency(db, TODAY), analytics.hr_profile(db, TODAY, None)["zone_time_pct_12w"])
    assert after == before  # volumen, rampa, constancia y zonas de carrera no se mueven
    w = analytics.walking(db, TODAY)
    assert w["total"] == {"sessions": 3, "km": 24.0, "hours": 7.5, "elevation_m": 4260}
    assert w["walking"]["sessions"] == 2 and w["walking"]["km"] == 12.0 and w["hiking"]["elevation_m"] == 4200 and w["last_session"] == "2026-11-24"
    assert "walking" in analytics.snapshot(db, today=TODAY)
    assert analytics.records(db)["most_elevation_activity"]["id"] == 22  # el senderismo sí cuenta para la capacidad vertical


def test_records_best_efforts_and_hr(db):
    r = analytics.records(db)
    assert r["longest_run"]["km"] == 21.1 and r["longest_trail"] == {"id": 11, "date": "2026-02-01", "km": 60.0, "elevation_m": 3500, "hours": 10.0}
    assert r["long_trails"][0]["elevation_m"] == 3500
    be = analytics.best_efforts(db)
    assert be["5000"]["pace"] == "5:00" and be["10000"]["seconds"] == 3100 and be["21098"]["activity_id"] == 10
    h = analytics.hr_profile(db, TODAY, None)
    assert h["max_hr_observed"] == 170 and h["max_hr_used"] == 170
    assert analytics.hr_profile(db, TODAY, 188)["max_hr_used"] == 188
    assert h["zones"][1] == {"zone": 2, "min_bpm": 102, "max_bpm": 119} and h["easy_pct"] == 42  # (600+1200)/4260 → 14% + 28%


def test_gym_and_weight(db):
    g = analytics.gym(db, TODAY)
    assert g["sessions_12w"] == 2 and g["last_session"] == "2026-11-27"
    assert g["top_exercises_12w"][0]["exercise"] == "squat" and g["top_exercises_12w"][0]["reps"] == 22 and g["top_exercises_12w"][0]["max_weight_kg"] == 60.0
    assert all(e["exercise"] != "unknown" for e in g["top_exercises_12w"])
    assert g["sets_12w"] == 4 and g["sets_with_weight_pct"] == 25
    w = analytics.weight(db)
    assert w["latest_kg"] == 90.5 and w["change_30d"] == -1.5 and w["change_90d"] == -1.5  # último registro anterior a cada corte


def test_predict_riegel_and_ultra_calibration():
    assert riegel(1500, 5, 10) == pytest.approx(1500 * 2 ** 1.06)
    p = predict_race({"5000": {"seconds": 1500}, "10000": {"seconds": 3100}}, 10, 0)
    assert p["ok"] and 3000 < p["seconds"] < 3300 and p["range_s"][0] < p["seconds"] < p["range_s"][1]
    ultra = predict_race({"5000": {"seconds": 1500}, "21098": {"seconds": 6900}}, 50, 2500,
                         [{"km": 60, "elevation_m": 3500, "seconds": 36000}])
    assert ultra["confidence"] == "baja" and len(ultra["estimates"]) == 2 and ultra["equivalent_km"] == 75.0
    assert not predict_race({}, 10)["ok"]


def _runs(S, specs):
    """specs: [(activity_id, pace_s_km, hr)] → una carrera plana de 1500 s a 1 Hz cada una"""
    with S() as s:
        for aid, pace, hr in specs:
            v = 1000 / pace
            s.execute(insert(Activity), [act(aid, "2026-11-01", km=1.0, secs=1500)])
            s.execute(insert(Sample), [dict(activity_id=aid, t=t, hr=hr, speed=v, altitude=100.0, distance_m=v * t) for t in range(1500)])
        s.commit()


def test_pace_zone_map_from_samples(tmp_path):
    engine = make_engine("sqlite:///" + str(tmp_path / "p.db"))
    Base.metadata.create_all(engine)
    S = make_session_factory(engine)
    _runs(S, [(1, 300, 170), (2, 360, 150), (3, 420, 138), (4, 480, 125)])
    with S() as db:
        curve = pace_zones.build_curve(db, "flat", today=date(2026, 12, 6))
        assert [round(b.hr) for b in curve] == sorted((round(b.hr) for b in curve), reverse=True)  # FC baja al ir más lento
        r = pace_zones.pace_to_zone(curve, 190, 360)
        assert r["ok"] and abs(r["expected_hr"] - 150) <= 2 and r["zone"] == 3 and r["confidence"] in ("media", "alta")
        z = pace_zones.zone_to_pace(curve, 190, 3)  # 133-152 ppm
        assert z["ok"] and z["pace_range_s_km"][0] < 360 < z["pace_range_s_km"][1] and z["hr_range"] == [133, 152]
        assert not pace_zones.zone_to_pace(curve, 190, 1)["ok"]  # nunca corres a <114 ppm
        assert pace_zones.pace_to_zone(curve, 190, 200)["note"].startswith("ritmo fuera")  # extrapolación avisada
        assert pace_zones.build_curve(db, "uphill", today=date(2026, 12, 6)) == []  # sin cuestas no inventa nada


def test_best_splits_mapping():
    assert _best_splits({"fastestSplit_5000": 1500.0, "fastestSplit_1000": 270.0, "x": 1}) == {"5000": 1500.0, "1000": 270.0}
    assert _best_splits({"fastestSplit_5000": None}) is None


@pytest.fixture
def client(db, tmp_path):
    store = Store(tmp_path)
    return TestClient(create_app(make_session_factory(db.get_bind()), store))


def test_api_snapshot_profile_and_calculators(client):
    snap = client.get("/api/coach/snapshot").json()
    assert snap["records"]["longest_run"]["km"] == 21.1 and snap["best_efforts"]["5000"]["pace"] == "5:00"
    assert snap["hr"]["max_hr_source"] == "p99 observado" and "21098" in snap["predictions_flat"]
    assert client.put("/api/coach/profile", json={"max_hr": 190, "resting_hr": 50, "notes": "rodilla ok"}).json()["max_hr"] == 190
    assert client.get("/api/coach/snapshot").json()["hr"]["max_hr_used"] == 190  # el perfil manda
    assert client.put("/api/coach/profile", json={"max_hr": 300}).status_code == 422
    assert client.get("/api/coach/pace-to-zone?pace_s_km=330&terrain=flat").json()["ok"] is False  # sin muestras en el fixture
    assert client.get("/api/coach/pace-to-zone?pace_s_km=10").status_code == 422
    p = client.get("/api/coach/predict?distance_km=42&elevation_m=0").json()
    assert p["ok"] and p["seconds"] > 3 * 3600
    assert client.get("/api/coach/predict?distance_km=0").status_code == 422


def test_rebuild_db_never_touches_coach_db(tmp_path, monkeypatch):
    coach_path, main_path = tmp_path / "coach.db", tmp_path / "garmin.db"
    ce = make_coach_engine(f"sqlite:///{coach_path}")
    migrate_coach(ce)
    cs = make_coach_sessions(ce)
    with cs() as s:
        s.add(AthleteProfile(id=1, max_hr=191, notes="no me borres"))
        s.commit()
    main_path.write_bytes(b"basura")  # una DB vieja que sí debe borrarse
    monkeypatch.setattr(config, "DB_PATH", main_path)
    monkeypatch.setattr(config, "COACH_DB_PATH", coach_path)
    cli._rebuild_db(Store(tmp_path))
    with cs() as s:
        assert s.get(AthleteProfile, 1).notes == "no me borres"
    assert main_path.read_bytes()[:6] == b"SQLite"  # se recreó desde cero


def test_activity_detail_zones_drift_and_power(tmp_path):
    engine = make_engine("sqlite:///" + str(tmp_path / "d.db"))
    Base.metadata.create_all(engine)
    S = make_session_factory(engine)
    from garmin_playground.coach.activity import activity_detail
    with S() as s:
        s.execute(insert(Activity), [act(1, "2026-11-10", "cycling", km=18, secs=1800, hr=140), act(2, "2026-11-20", "cycling", km=18, secs=1800, hr=140)])
        # 1800 s a 10 m/s: primeros 900 s a 120 ppm (Z3 con FC máx 190 = 70-80%... 120/190=63% → Z2), luego 900 s a 160 ppm (84% → Z4)
        s.execute(insert(Sample), [dict(activity_id=1, t=t, hr=120 if t < 900 else 160, speed=10.0, distance_m=10.0 * t, altitude=100.0, power=200.0) for t in range(1800)])
        s.commit()
    with S() as db:
        d = activity_detail(db, 1, 190)
        z = d["hr_zones"]["minutes"]
        assert z["Z2"] == 15.0 and z["Z4"] == 15.0 and z["Z1"] == 0 and d["hr_zones"]["pct"]["Z2"] == 50
        assert d["splits_note"] == "por 5 km" and len(d["splits"]) == 3 and d["splits"][0]["avg_hr"] == 120
        assert d["hr_drift"]["hr_change_pct"] > 25 and d["hr_drift"]["efficiency_change_pct"] < -20  # misma velocidad con más FC
        assert d["power"]["avg_w"] == 200 and d["power"]["variability_index"] == 1.0
        assert [x["id"] for x in d["similar_previous"]] == []  # la 2 es posterior
        assert activity_detail(db, 2, 190)["similar_previous"][0]["id"] == 1
        assert activity_detail(db, 99, 190)["error"]


class FakeGarmin:
    def __init__(self, aid, day="2026-11-05", owned=True):
        self.aid, self.day, self.owned, self.calls = aid, day, owned, []

    def activity_details(self, aid):
        from garmin_playground.client import GarminHTTPError
        self.calls.append("details")
        if not self.owned or aid != self.aid:
            raise GarminHTTPError("404")
        return {"activityId": aid, "summaryDTO": {"startTimeLocal": f"{self.day}T07:00:00.0"}}

    def iter_activities(self, start, end):
        self.calls.append("list")
        yield {"activityId": self.aid, "activityName": "Ruta", "activityType": {"typeKey": "trail_running"}, "startTimeLocal": f"{self.day} 07:00:00",
               "duration": 3600, "distance": 10000, "elevationGain": 500}

    def download_fit(self, aid):
        self.calls.append("fit")
        return None  # sin FIT: se importa solo el resumen


def test_import_activity_by_id(tmp_path):
    from garmin_playground.coach.importer import import_activity
    engine = make_engine("sqlite:///" + str(tmp_path / "i.db"))
    Base.metadata.create_all(engine)
    S = make_session_factory(engine)
    store = Store(tmp_path / "data")
    with S() as db:
        c = FakeGarmin(777)
        r = import_activity(db, store, c, 777)
        assert r["imported"] and r["km"] == 10.0 and r["type"] == "trail_running" and c.calls == ["details", "list", "fit"]
        assert 777 in store.known_ids() and (store.details / "777.json").exists()  # los archivos crudos quedan en data/
        assert db.get(Activity, 777).elevation_gain_m == 500
        c2 = FakeGarmin(777)
        assert import_activity(db, store, c2, 777)["already_in_db"] and c2.calls == []  # no vuelve a llamar a Garmin
        assert "no es de este atleta" in import_activity(db, store, FakeGarmin(5, owned=False), 5)["error"]


def test_tool_group_enum_matches_groups():
    from garmin_playground.coach.tools import TOOLS
    from garmin_playground.groups import GROUPS
    enum = next(t for t in TOOLS if t["name"] == "get_activities")["input_schema"]["properties"]["group"]["enum"]
    assert enum == [g["key"] for g in GROUPS if g["key"] in enum] and set(enum) == {g["key"] for g in GROUPS}
