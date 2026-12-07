import pytest

from garmin_playground import config
from garmin_playground.fitparse import parse_fit, read_fit_bytes

FIT = config.DATA_DIR / "fit" / "22085843319.zip"  # running real; data/ no está en el repo


@pytest.mark.skipif(not FIT.exists(), reason="requiere data/ local")
def test_parse_real_running_fit():
    p = parse_fit(read_fit_bytes(FIT), "running")
    assert len(p.samples) > 100 and p.laps
    s = p.samples[len(p.samples) // 2]
    assert -90 <= s["lat"] <= 90 and -180 <= s["lon"] <= 180
    assert 100 < s["cadence"] < 240  # pasos/min, no por pierna
    assert p.samples[0]["t"] == 0


def test_garbage_raises():
    with pytest.raises(Exception):
        parse_fit(b"nope")
