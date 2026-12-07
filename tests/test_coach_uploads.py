import io
import json
import math
from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import insert

from garmin_playground.api.app import create_app
from garmin_playground.coach import gpx, tools
from garmin_playground.coach.db import make_coach_engine, make_coach_sessions, migrate_coach
from garmin_playground.coach.llm import TurnResult
from garmin_playground.db import make_engine, make_session_factory
from garmin_playground.models import Activity, Base
from garmin_playground.store import Store

M_PER_DEG = 111195.0  # metros por grado de latitud (R=6371 km)


def make_gpx(km=20, peak=600, noise=1.0, ele=True, wpts=()):
    """Ruta recta al norte: sube 0→peak en la primera mitad y baja en la segunda, con ruido de ±noise m cada 10 m."""
    n = int(km * 1000 / 10)
    pts = []
    for i in range(n + 1):
        frac = i / n
        e = peak * (1 - abs(2 * frac - 1)) + (noise if i % 2 else -noise)
        pts.append(f'<trkpt lat="{10 + i * 10 / M_PER_DEG:.7f}" lon="-90.0"> {"<ele>%.1f</ele>" % e if ele else ""} </trkpt>')
    w = "".join(f'<wpt lat="{10 + k * 1000 / M_PER_DEG:.7f}" lon="-90.0"><name>{nm}</name></wpt>' for nm, k in wpts)
    return f'<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">{w}<trk><name>Ruta test</name><trkseg>{"".join(pts)}</trkseg></trk></gpx>'.encode()


def test_gpx_distance_gain_climbs_and_noise_immunity():
    a = gpx.analyze(make_gpx())
    assert a["distance_km"] == pytest.approx(20.0, abs=0.3)
    assert 560 <= a["elevation_gain_m"] <= 620  # el ruido de ±1 m cada 10 m NO infla el desnivel (serían miles de metros)
    assert 560 <= a["elevation_loss_m"] <= 620
    assert a["elevation_gain_garmin_equiv_m"] == round(a["elevation_gain_m"] * gpx.GARMIN_FACTOR)
    assert a["max_alt_m"] >= 595 and a["min_alt_m"] <= 5
    climb = a["climbs"][0]
    assert climb["start_km"] < 1 and 9 <= climb["end_km"] <= 10.5 and climb["gain_m"] >= 560 and climb["avg_grade_pct"] == pytest.approx(6, abs=0.8)
    assert a["descents"][0]["start_km"] >= 9 and a["terrain_km"]["subida 3-8%"] > 8 and a["terrain_km"]["bajada 3-8%"] > 8
    assert len(a["per_km_gain_loss"]) == 20 and a["per_km_gain_loss"][2][1] > 25  # ~30 m de subida por km


def test_gpx_waypoints_map_to_km():
    a = gpx.analyze(make_gpx(wpts=[("Cumbre", 10), ("Aviso 1", 5)]))
    assert [(w["name"], round(w["km"])) for w in a["waypoints"]] == [("Aviso 1", 5), ("Cumbre", 10)]


def test_gpx_without_elevation_and_invalid_inputs():
    a = gpx.analyze(make_gpx(ele=False))
    assert a["has_elevation"] is False and "no trae altitud" in a["note"] and "elevation_gain_m" not in a
    for bad in (b"esto no es xml", b"<kml></kml>", b'<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg><trkpt lat="1" lon="1"/></trkseg></trk></gpx>'):
        with pytest.raises(gpx.GpxError):
            gpx.analyze(bad)


def test_gpx_segment_zoom():
    s = gpx.segment(make_gpx(), 2, 8, 500)
    assert s["length_km"] == 6 and 340 <= s["gain_m"] <= 380 and s["loss_m"] < 25
    assert s["avg_grade_pct"] == pytest.approx(6, abs=0.8) and 4 <= s["max_grade_pct"] <= 9
    assert s["profile_km_alt_grade"][0][0] == 2.0 and len(s["profile_km_alt_grade"]) == 13
    with pytest.raises(gpx.GpxError):
        gpx.segment(make_gpx(), 8, 2)
    with pytest.raises(gpx.GpxError):
        gpx.segment(make_gpx(), 50, 60)


class Fake:
    def __init__(self, turns):
        self.turns, self.calls = list(turns), []

    def run_turn(self, *, model, system, messages, tools, effort, on_text, on_tool):
        self.calls.append(json.loads(json.dumps(messages)))
        t = self.turns.pop(0) if len(self.turns) > 1 else self.turns[0]
        [on_text(b["text"]) for b in t.blocks if b["type"] == "text"]
        return t


@pytest.fixture
def stack(tmp_path):
    engine = make_engine("sqlite:///" + str(tmp_path / "m.db"))
    Base.metadata.create_all(engine)
    S = make_session_factory(engine)
    with S() as s:  # historial: un 5K/10K/21K y un trail largo, para que la predicción tenga con qué calibrar
        s.execute(insert(Activity), [
            dict(id=1, name="calle", type_key="running", start_time=datetime(2026, 3, 1, 7), distance_m=21100, duration_s=7200, elevation_gain_m=100,
                 best_splits={"5000": 1500.0, "10000": 3100.0, "21098": 6900.0}, has_samples=False, has_gps=False),
            dict(id=2, name="ultra", type_key="trail_running", start_time=datetime(2025, 11, 21, 6), distance_m=60000, duration_s=36000, elevation_gain_m=3500, has_samples=False, has_gps=False)])
        s.commit()
    ce = make_coach_engine("sqlite:///" + str(tmp_path / "c.db"))
    migrate_coach(ce)
    holder = {"llm": Fake([TurnResult(blocks=[{"type": "text", "text": "ok"}], stop_reason="end_turn")])}
    app = create_app(S, Store(tmp_path), coach_sessions=make_coach_sessions(ce), llm_factory=lambda: holder["llm"])
    return TestClient(app), holder, tmp_path


def up(c, name, data):
    return c.post("/api/coach/uploads", params={"name": name}, content=data, headers={"content-type": "application/octet-stream"})


def test_upload_gpx_image_and_rejections(stack):
    c, _, tmp = stack
    r = up(c, "ultravolcanes.gpx", make_gpx())
    assert r.status_code == 201 and r.json()["kind"] == "gpx" and r.json()["meta"]["distance_km"] == pytest.approx(20, abs=0.3)
    assert (tmp / "coach_uploads" / f"{r.json()['id']}.gpx").exists()
    assert c.get(f"/api/coach/uploads/{r.json()['id']}/file").content.startswith(b"<?xml")
    assert up(c, "malo.gpx", b"no es xml").status_code == 422
    assert up(c, "cosa.pdf", b"%PDF").status_code == 415
    assert up(c, "foto.png", b"no es imagen").status_code == 422
    assert c.get("/api/coach/uploads/../x/file").status_code in (404, 422) and c.get("/api/coach/uploads/zzzzzzzzzzzz/file").status_code == 404
    big = io.BytesIO()
    Image.new("RGB", (3200, 2000), "red").save(big, "PNG")
    im = up(c, "perfil.png", big.getvalue()).json()
    assert im["kind"] == "image"
    saved = Image.open(io.BytesIO(c.get(f"/api/coach/uploads/{im['id']}/file").content))
    assert saved.format == "JPEG" and max(saved.size) == 1568  # reducida para no gastar tokens


def test_chat_with_attachments_reaches_the_model_and_display_hides_markers(stack):
    c, holder, _ = stack
    g = up(c, "carrera.gpx", make_gpx()).json()
    img = io.BytesIO()
    Image.new("RGB", (400, 300), "blue").save(img, "PNG")
    i = up(c, "altimetria.png", img.getvalue()).json()
    cid = c.post("/api/coach/conversations").json()["id"]
    with c.stream("POST", f"/api/coach/conversations/{cid}/chat", json={"message": "mira esta carrera", "attachments": [g["id"], i["id"]]}) as r:
        list(r.iter_lines())
    sent = holder["llm"].calls[0][0]["content"]
    assert sent[0] == {"type": "text", "text": "mira esta carrera"}
    assert sent[1]["text"] == f"[adjunto gpx id={g['id']} nombre=carrera.gpx]"
    assert sent[2]["text"].startswith("[adjunto imagen") and sent[3]["type"] == "image" and sent[3]["source"]["media_type"] == "image/jpeg" and sent[3]["source"]["data"]
    shown = c.get(f"/api/coach/conversations/{cid}/messages").json()["messages"][0]
    assert shown["text"] == "mira esta carrera"  # los marcadores no se ven
    assert [(a["kind"], a["name"]) for a in shown["attachments"]] == [("gpx", "carrera.gpx"), ("imagen", "altimetria.png")]
    # solo adjunto, sin texto; y adjunto inexistente
    with c.stream("POST", f"/api/coach/conversations/{cid}/chat", json={"message": "", "attachments": [g["id"]]}) as r:
        assert r.status_code == 200
        list(r.iter_lines())
    assert c.post(f"/api/coach/conversations/{cid}/chat", json={"message": "x", "attachments": ["deadbeef0000"]}).status_code == 422
    assert c.post(f"/api/coach/conversations/{cid}/chat", json={"message": "  "}).status_code == 422


def test_analyze_route_and_segment_tools(stack):
    c, _, tmp = stack
    g = up(c, "carrera.gpx", make_gpx(km=50, peak=2000)).json()
    S = make_session_factory(make_engine("sqlite:///" + str(tmp / "m.db")))
    CS = make_coach_sessions(make_coach_engine("sqlite:///" + str(tmp / "c.db")))
    with S() as db, CS() as cdb:
        ctx = tools.ToolCtx(db, cdb, date(2026, 12, 6), tmp / "coach_uploads")
        out = tools.execute("analyze_route", {"upload_id": g["id"]}, ctx)
        assert out["route"]["distance_km"] == pytest.approx(50, abs=0.5) and out["route"]["elevation_gain_garmin_equiv_m"] > 2000
        assert out["prediction"]["ok"] and out["prediction"]["hms"].count(":") == 2 and len(out["prediction"]["estimates"]) == 2  # Riegel + trail propio
        assert out["athlete_reference"]["longest_trail"] is None or out["athlete_reference"]["long_trails"][0]["km"] == 60.0
        seg = tools.execute("get_route_segment", {"upload_id": g["id"], "start_km": 10, "end_km": 20, "resolution_m": 1000}, ctx)
        assert seg["length_km"] == 10 and len(seg["profile_km_alt_grade"]) == 11
        assert "error" in tools.execute("get_route_segment", {"upload_id": g["id"], "start_km": 30, "end_km": 10}, ctx)
        assert tools.execute("analyze_route", {"upload_id": "000000000000"}, ctx) == {"error": "adjunto GPX no encontrado"}
