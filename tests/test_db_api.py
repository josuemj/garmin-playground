import io
import json
import zipfile
from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, func
from sqlalchemy.pool import StaticPool

from garmin_playground.api.app import create_app
from garmin_playground.db import make_engine, make_session_factory
from garmin_playground.ingest import sync_db
from garmin_playground.models import Activity, Base, Lap, Sample
from garmin_playground.store import Store


def act(i, day, type_key="running", dist=10000, gain=100):
    return {"activityId": i, "activityName": f"A{i}", "startTimeLocal": f"{day} 07:00:00",
            "activityType": {"typeKey": type_key}, "distance": dist, "duration": 3000,
            "averageSpeed": 3.3, "averageHR": 150, "elevationGain": gain,
            "hrTimeInZone_1": 10, "hrTimeInZone_2": 20, "hrTimeInZone_3": 30,
            "hrTimeInZone_4": 40, "hrTimeInZone_5": 50}


def fake_fit_zip():
    """FIT mínimo no disponible sin escritor: un zip con basura prueba la tolerancia."""
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("x.fit", b"esto no es un fit")
    return b.getvalue()


@pytest.fixture
def env(tmp_path):
    store = Store(tmp_path)
    store.save_summary(act(1, "2026-03-02"))
    store.save_summary(act(2, "2026-03-04", "cycling", 40000, 500))
    store.save_summary(act(3, "2026-02-01", "strength_training", None, None))
    store.save_fit(1, fake_fit_zip())  # FIT roto
    (tmp_path / "weight.json").write_text(json.dumps([
        {"calendarDate": "2026-03-01", "weight": 86500.0},
        {"calendarDate": "2026-03-08", "weight": 85900.0}, {"calendarDate": "2026-03-09", "weight": None}]))
    engine = make_engine("sqlite://")
    engine.dispose()
    engine = make_engine("sqlite:///" + str(tmp_path / "t.db"))
    Base.metadata.create_all(engine)
    sessions = make_session_factory(engine)
    return store, sessions


def test_ingest_tolerates_bad_fit_and_is_idempotent(env):
    store, sessions = env
    with sessions() as s:
        rep = sync_db(s, store)
        assert rep.activities == 3 and len(rep.failed) == 1 and rep.without_fit == 2 and rep.weight == 2
        rep2 = sync_db(s, store)
        assert s.scalar(select(func.count()).select_from(Activity)) == 3
        assert rep2.activities == 3


def test_ingest_only_missing(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
        store.save_summary(act(9, "2026-03-10"))
        rep = sync_db(s, store, only_missing=True)
        assert rep.activities == 1


def test_api_activities_filters_and_detail(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
        s.add(Sample(activity_id=2, t=0, hr=100)); s.add(Lap(activity_id=2, idx=0, distance_m=1000))
        s.commit()
    c = TestClient(create_app(sessions, store))
    r = c.get("/api/activities").json()
    assert r["total"] == 3 and r["items"][0]["id"] == 2  # más reciente primero
    assert c.get("/api/activities?type=running").json()["total"] == 1
    assert c.get("/api/activities?type=running,cycling").json()["total"] == 2
    assert c.get("/api/activities?min_km=20").json()["total"] == 1
    assert c.get("/api/activities?date_from=2026-03-03").json()["total"] == 1
    assert c.get("/api/activities?limit=1&offset=1").json()["items"][0]["id"] == 1
    d = c.get("/api/activities/2").json()
    assert d["laps"][0]["distance_m"] == 1000 and d["hr_zones_s"] == [10, 20, 30, 40, 50]
    assert c.get("/api/activities/999").status_code == 404
    assert {t["type_key"]: t["count"] for t in c.get("/api/types").json()}["running"] == 1


def test_samples_downsampling(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
        s.add_all([Sample(activity_id=2, t=i, hr=100 + i % 50, altitude=None) for i in range(5000)])
        s.commit()
    c = TestClient(create_app(sessions, store))
    r = c.get("/api/activities/2/samples?max_points=500").json()
    assert r["count"] == 5000 and r["returned"] == 500
    assert r["t"][0] == 0 and r["t"][-1] == 4999 and r["altitude"] is None and len(r["hr"]) == 500


def test_weekly_and_weight(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
        s.add(Activity(id=50, type_key="running", start_time=datetime.now(), distance_m=5000,
                       elevation_gain_m=50, duration_s=1500, has_samples=False, has_gps=False))
        s.commit()
    c = TestClient(create_app(sessions, store))
    w = c.get("/api/stats/weekly?weeks=4").json()
    assert len(w) == 4 and w[-1]["km"] == 5.0 and w[-1]["sessions"] == 1 and w[0]["sessions"] == 0
    assert c.get("/api/weight").json() == [{"day": "2026-03-01", "kg": 86.5}, {"day": "2026-03-08", "kg": 85.9}]
    assert len(c.get("/api/weight?date_from=2026-03-05").json()) == 1


HR_ZONES_RAW = [{"trainingMethod": "HR_MAX", "zone1Floor": 100, "zone2Floor": 120, "zone3Floor": 140, "zone4Floor": 160,
                 "zone5Floor": 180, "maxHeartRateUsed": 200, "sport": "DEFAULT"}]


class FakeClient:
    def iter_activities(self, s, e):
        return iter([act(77, date.today().isoformat())])
    def activity_details(self, i): return {"id": i}
    def download_fit(self, i): return fake_fit_zip()
    def weight(self, s, e): return [{"calendarDate": "2026-03-20", "weight": 85000.0}]
    def heart_rate_zones(self): return HR_ZONES_RAW


def test_sync_endpoint(env):
    store, sessions = env
    app = create_app(sessions, store, client_factory=FakeClient)
    c = TestClient(app)
    assert c.get("/api/sync").json()["state"] == "idle"
    assert c.post("/api/sync").status_code == 202
    for _ in range(100):
        st = c.get("/api/sync").json()
        if st["state"] != "running":
            break
        import time; time.sleep(0.05)
    assert st["state"] == "done", st
    assert c.get("/api/activities/77").status_code == 200
    assert len(c.get("/api/weight").json()) == 3  # el peso nuevo se mezcla con lo existente
    z = c.get("/api/hr-zones").json()  # el sync guarda las zonas del reloj
    assert z["max_hr"] == 200 and [(x["min_bpm"], x["max_bpm"]) for x in z["zones"]] == [(100, 119), (120, 139), (140, 159), (160, 179), (180, 200)]


def test_search_and_health(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
        s.get(Activity, 1).location_name = "Antigua Guatemala"
        s.get(Activity, 2).name = "Subida al Volcán"
        s.commit()
    c = TestClient(create_app(sessions, store))
    ids = lambda qs: [a["id"] for a in c.get("/api/activities?" + qs).json()["items"]]
    assert ids("q=antigua") == [1]
    assert ids("q=volcán") == [2]
    assert ids("q=VOLCAN") == [2]  # sin acentos ni mayúsculas
    assert ids("q=strength training") == [3]
    assert ids("q=antigua guatemala") == [1]  # todas las palabras
    assert ids("q=antigua volcán") == []
    assert ids("q=strength") == [3]  # por tipo
    assert ids("q=cycling&min_km=20") == [2]  # combina con otros filtros
    assert c.get("/api/health").json()["activities"] == 3


def test_empty_type_filter_is_ignored(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
    c = TestClient(create_app(sessions, store))
    assert c.get("/api/activities?type=&limit=25").json()["total"] == 3
    assert c.get("/api/activities?type=,").json()["total"] == 3
    assert c.get("/api/stats/weekly?type=").status_code == 200


def test_groups_summary_monthly_and_elevation_filter(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
    c = TestClient(create_app(sessions, store))
    g = {x["key"]: x for x in c.get("/api/groups").json()}
    assert "trail_running" in g["running"]["types"] and "indoor_cycling" in g["cycling"]["types"]
    assert "walking" not in g["running"]["types"] and g["walking"]["types"] == ["walking", "hiking"]  # caminar no cuenta como correr
    assert g["running"]["count"] == 1 and g["cycling"]["count"] == 1 and g["other"]["count"] == 1
    assert c.get("/api/activities?group=cycling").json()["total"] == 1
    assert c.get("/api/activities?group=nope").status_code == 404
    assert c.get("/api/activities?min_elev=300").json()["total"] == 1  # solo el ciclismo (500 m)
    sm = c.get("/api/stats/summary?group=running").json()
    assert sm["sessions"] == 1 and sm["km"] == 10.0 and sm["elevation_m"] == 100 and sm["by_type"][0]["type_key"] == "running"
    assert abs(sm["avg_speed"] - 10000 / 3000) < 1e-6
    both = c.get("/api/stats/summary?date_from=2026-03-01&date_to=2026-03-31").json()
    assert both["sessions"] == 2 and both["km"] == 50.0
    m = c.get("/api/stats/monthly?date_from=2026-01-01&date_to=2026-04-30").json()
    assert [x["month"] for x in m] == ["2026-01", "2026-02", "2026-03", "2026-04"]
    assert m[2]["sessions"] == 2 and m[1]["sessions"] == 1 and m[3]["sessions"] == 0
    h = c.get("/api/health").json()
    assert h["first"] == "2026-02-01" and h["last"] == "2026-03-04"


def test_series_by_week_month_year(env):
    store, sessions = env
    with sessions() as s:
        sync_db(s, store)
    c = TestClient(create_app(sessions, store))
    # 2026-03-02 (lunes) y 2026-03-04 caen en la misma semana
    w = c.get("/api/stats/series?granularity=week&date_from=2026-02-23&date_to=2026-03-08").json()
    assert [x["start"] for x in w] == ["2026-02-23", "2026-03-02"]
    assert w[1]["sessions"] == 2 and w[1]["km"] == 50.0
    m = c.get("/api/stats/series?granularity=month&date_from=2026-01-01&date_to=2026-03-31").json()
    assert [x["start"] for x in m] == ["2026-01-01", "2026-02-01", "2026-03-01"] and m[2]["sessions"] == 2
    y = c.get("/api/stats/series?granularity=year&group=cycling").json()
    assert y == [{"start": "2026-01-01", "km": 40.0, "elevation_m": 500, "seconds": 3000, "sessions": 1}]
    assert len(c.get("/api/stats/series").json()) == 26  # semanal por defecto
    assert c.get("/api/stats/series?granularity=day").status_code == 422


def test_hr_zones_sin_sincronizar(env):
    store, sessions = env
    assert TestClient(create_app(sessions, store)).get("/api/hr-zones").json() is None
