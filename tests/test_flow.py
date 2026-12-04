from datetime import date

from garmin_playground.analyze import report
from garmin_playground.export import export_range, sync_week
from garmin_playground.store import Store


def act(i, day, dist=10000, speed=3.0, hr=150):
    return {"activityId": i, "activityName": f"Run {i}", "startTimeLocal": f"{day} 07:00:00",
            "activityType": {"typeKey": "running"}, "distance": dist, "duration": dist / speed,
            "averageSpeed": speed, "averageHR": hr, "maxHR": 175, "elevationGain": 100}


class Fake:
    def __init__(self, acts):
        self.acts, self.detail_calls = acts, 0

    def iter_activities(self, s, e):
        return iter([a for a in self.acts if s.isoformat() <= a["startTimeLocal"][:10] <= e.isoformat()])

    def activity_details(self, i):
        self.detail_calls += 1
        return {"id": i}

    def download_fit(self, i):
        return b"PK-fake"


def test_export_idempotent_and_week_skip(tmp_path):
    store = Store(tmp_path)
    c = Fake([act(1, "2026-03-02"), act(2, "2026-03-04")])
    r = export_range(c, store, date(2026, 1, 1), date(2026, 11, 30))
    assert r.new == 2 and c.detail_calls == 2
    calls = c.detail_calls
    r = sync_week(c, store, date(2026, 3, 5))
    assert r.skipped and c.detail_calls == calls  # semana completa → no exporta
    c.acts.append(act(3, "2026-03-05"))
    r = sync_week(c, store, date(2026, 3, 5))
    assert not r.skipped and r.new == 1


def test_report_compares(tmp_path):
    store = Store(tmp_path)
    for a in [act(1, "2026-03-01", speed=2.8, hr=155), act(2, "2026-03-08", speed=2.9, hr=152),
              act(3, "2026-03-15", speed=3.1, hr=150)]:
        store.save_summary(a)
    name, md = report(store)
    assert "más rápido" in md and name.endswith("_3.md")


def test_client_retries_then_raises(monkeypatch):
    import pytest
    from garmin_playground import client as cl

    class R:
        status_code = 429
        headers = {"Retry-After": "0"}

    class S:
        headers = {}
        n = 0

        def get(self, *a, **k):
            S.n += 1
            return R()

    monkeypatch.setattr(cl.time, "sleep", lambda s: None)
    c = cl.GarminClient("t", session=S(), delay=(0, 0))
    with pytest.raises(cl.RateLimited):
        c.activity_details(1)
    assert S.n == 5


def test_api_key_exchange_plain_text(monkeypatch):
    import requests
    from garmin_playground import config

    class R:
        ok = True
        text = "eyJ.fake.jwt\n"

        def json(self):
            raise ValueError

    seen = {}

    def post(url, headers, timeout):
        seen.update(url=url, h=headers)
        return R()

    monkeypatch.setattr(requests, "post", post)
    monkeypatch.setenv("GARMIN_API_KEY", "ApiKey GCDC_x")
    monkeypatch.setattr(config, "load_dotenv", lambda *a, **k: None)
    assert config.get_token() == "eyJ.fake.jwt"
    assert seen["h"]["Authorization"] == "ApiKey GCDC_x"
    assert seen["url"].startswith("https://personal.connectapi.garmin.com/personalapitoken-service")


def test_fit_download_sends_non_json_accept_and_http_error_is_not_fatal(tmp_path):
    from garmin_playground import client as cl

    seen = {}

    class R:
        status_code = 200
        ok = True
        content = b"PK"

    class S:
        headers = {}

        def get(self, url, params=None, timeout=0, headers=None):
            seen["h"] = headers
            return R()

    c = cl.GarminClient("t", session=S(), delay=(0, 0))
    assert c.download_fit(1) == b"PK" and seen["h"] == {"Accept": "*/*"}

    class Bad(Fake):
        def download_fit(self, i):
            raise cl.GarminHTTPError("HTTP 406")

    store = Store(tmp_path)
    r = export_range(Bad([act(1, "2026-03-02"), act(2, "2026-03-03")]), store,
                     date(2026, 1, 1), date(2026, 11, 30))
    assert r.new == 2 and r.failed == 2 and len(store.known_ids()) == 2
