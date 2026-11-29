from datetime import datetime, timedelta

import pytest

from minchu import messages
from minchu.channels import twilio
from minchu.geo import bearing_deg, compass8, destination, haversine_km
from minchu.nowcast import Nowcaster
from minchu.simulator import SCENARIOS, Simulator
from minchu.storm import Cell, RiskGrid, Strike
from minchu.weather import detect_cells, risk_score


def test_geo_roundtrip():
    lat, lon = destination(16.0, 77.0, 45, 50)
    assert abs(haversine_km(16.0, 77.0, lat, lon) - 50) < 0.05
    assert abs(bearing_deg(16.0, 77.0, lat, lon) - 45) < 0.5
    assert compass8(44) == "NE" and compass8(359) == "N" and compass8(200) == "S"


def test_cell_lifecycle_and_projection():
    c = Cell("T-1", 16.0, 77.0, heading=90, speed_kmh=30, radius_max_km=10, intensity_max=1.0, lifetime_min=100)
    assert c.intensity_at(0) == 0
    assert c.intensity_at(50) == pytest.approx(1.0)
    assert c.intensity_at(99) < 0.2
    lat, lon = c.position_at(60)
    assert haversine_km(16.0, 77.0, lat, lon) == pytest.approx(30, rel=0.01)
    assert lon > 77.0  # moved east


def test_nowcast_eta_levels():
    # village 30 km east of a cell moving east at 30 km/h, radius 5 (+8 buffer)
    vlat, vlon = destination(16.0, 77.0, 90, 30)
    nc = Nowcaster([1, 2], [vlat, 17.5], [vlon, 77.0])
    c = Cell("T-1", 16.0, 77.0, 90, 30, 5, 1.0, 10_000, observed_radius_km=5, observed_intensity=1.0)
    now = datetime(2026, 1, 1, 12)
    out = nc.evaluate([c], [], now, buffer_km=8, warning_min=30, watch_min=60, danger_strike_km=10)
    assert 2 not in out  # far village unaffected
    assert out[1].level == "watch" and 32 <= out[1].eta_min <= 36
    c.advance(10)
    out = nc.evaluate([c], [], now, buffer_km=8, warning_min=30, watch_min=60, danger_strike_km=10)
    assert out[1].level == "warning" and 22 <= out[1].eta_min <= 26
    # a strike 5 km away => danger immediately
    s = Strike(1, now, *destination(vlat, vlon, 0, 5), "T-1", 20, "-")
    out = nc.evaluate([c], [s], now, buffer_km=8, warning_min=30, watch_min=60, danger_strike_km=10)
    assert out[1].level == "danger"


def test_simulator_produces_strikes_and_finishes():
    sim = Simulator(seed=1)
    t = datetime(2026, 9, 14, 13)
    sim.start("raichur_squall", t)
    total = 0
    for m in range(1, 240):
        total += len(sim.step(t + timedelta(minutes=m)))
    assert total > 200
    assert sim.finished(t + timedelta(minutes=239), 30)
    assert all(s.duration_min > 60 for s in SCENARIOS.values())


def test_risk_score_and_cell_detection():
    assert risk_score(95, 100, 0) >= 0.85
    assert risk_score(0, 3000, 0) == 0.55
    assert risk_score(0, 0, 0) == 0
    g = RiskGrid(15.0, 16.0, 76.0, 77.0, 0.25)
    import numpy as np

    g.values[:] = 0
    g.values[1:3, 1:3] = 0.9
    u = np.full(g.values.shape, 20.0)
    v = np.zeros(g.values.shape)
    cells = detect_cells(g, u, v)
    assert len(cells) == 1
    assert 85 < cells[0].heading < 95  # wind u>0 => moving east


@pytest.mark.parametrize("level", ["warning", "danger", "watch", "all_clear"])
@pytest.mark.parametrize("lang", ["kn", "hi", "te", "en"])
def test_templates_render(level, lang):
    shelter = {"kind": "school", "name": "GHPS Kavital", "name_kn": "ಸರ್ಕಾರಿ ಶಾಲೆ", "distance_m": 340, "bearing": 10}
    t = messages.render(level, lang, eta=23, shelter=shelter, village="Kavital")
    assert t.text and "{" not in t.text
    if level == "warning":
        assert "25" in t.text and "1" in t.text and "2" in t.text
        assert messages.validate_ai_text(t.text, level, 25)


def test_shelter_phrase_and_fallback():
    assert "300 ಮೀಟರ್ ಉತ್ತರ" in messages.shelter_phrase({"kind": "school", "name_kn": "ಶಾಲೆ", "distance_m": 300, "bearing": 5}, "kn")
    assert "1.2 km to the east" in messages.shelter_phrase({"kind": "clinic", "name": "PHC", "distance_m": 1200, "bearing": 90}, "en")
    assert messages.shelter_phrase(None, "kn") == messages.FALLBACK_SHELTER["kn"]


def test_ai_validation_rejects_unsafe_text():
    assert not messages.validate_ai_text("Go inside now.", "warning", 20)  # no keypad digits / minutes
    assert not messages.validate_ai_text("x" * 600, "warning", 20)


def test_twilio_signature_roundtrip(monkeypatch):
    from minchu.config import settings

    monkeypatch.setattr(settings, "twilio_token", "secret")
    params = {"CallSid": "CA1", "Digits": "1"}
    sig = twilio.signature("https://x.example/twilio/gather/5", params, "secret")
    assert twilio.valid_signature("https://x.example/twilio/gather/5", params, sig)
    assert not twilio.valid_signature("https://x.example/twilio/gather/5", {**params, "Digits": "2"}, sig)


def test_twiml_has_gather_and_escapes():
    xml = twilio.alert_twiml("A & B <x>", "kn", None, "https://h/twilio/gather/1", "https://h/twilio/voice/1?repeat=1")
    assert "<Gather" in xml and "kn-IN" in xml and "&amp;" in xml and "&lt;x&gt;" in xml
