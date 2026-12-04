from datetime import datetime, timedelta

import pytest

from minchu import messages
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


def test_shelter_phrase_and_fallback():
    assert "300 ಮೀಟರ್ ಉತ್ತರ" in messages.shelter_phrase({"kind": "school", "name_kn": "ಶಾಲೆ", "distance_m": 300, "bearing": 5}, "kn")
    assert "1.2 km to the east" in messages.shelter_phrase({"kind": "clinic", "name": "PHC", "distance_m": 1200, "bearing": 90}, "en")
    assert messages.shelter_phrase(None, "kn") == messages.FALLBACK_SHELTER["kn"]


def test_chat_text_is_the_alert_with_a_header_and_no_keypad_hint():
    out = messages.chat_text("warning", "en", "Go to the school now.", "Manvi")
    assert out.splitlines()[0] == "⚡ LIGHTNING WARNING · Manvi" and out.endswith("Go to the school now.")
    assert "Reply 1" not in out


@pytest.mark.parametrize("lang", ["kn", "hi", "te", "en"])
def test_safety_answer_for_every_language_has_the_tips_and_emergency_numbers(lang):
    shelter = {"kind": "school", "name": "GHPS Kavital", "name_kn": "ಸರ್ಕಾರಿ ಶಾಲೆ", "distance_m": 340, "bearing": 10}
    calm = messages.safety_answer(lang)
    assert messages.SAFETY_TIPS[lang] in calm and messages.EMERGENCY[lang] in calm and "112" in calm and "108" in calm
    now = messages.safety_answer(lang, "warning", 23, shelter, "Kavital")
    assert now.index("Kavital") < now.index(messages.SAFETY_TIPS[lang])  # what to do right now comes first
    assert "{" not in now and "Press 1" not in now


def test_rate_limiter_counts_per_key_and_forgets_after_the_window(monkeypatch):
    from minchu import ratelimit

    rl = ratelimit.RateLimiter(2, 60)
    t = [1000.0]
    monkeypatch.setattr(ratelimit.time, "monotonic", lambda: t[0])
    assert rl.allow("a") and rl.allow("a") and not rl.allow("a")
    assert rl.allow("b")
    t[0] += 61
    assert rl.allow("a")


# ----------------------------------------------------------------- MET Norway fallback


def _metno_sample(symbol_1h="clearsky_day", symbol_6h="clearsky_day", wind=5.0, wind_from=270.0, p_thunder=None):
    d1 = {"precipitation_amount": 0.4}
    if p_thunder is not None:
        d1["probability_of_thunder"] = p_thunder
    return {
        "properties": {
            "timeseries": [
                {
                    "time": "2026-11-29T11:00:00Z",
                    "data": {
                        "instant": {"details": {"air_temperature": 29.0, "relative_humidity": 60.0, "wind_speed": wind, "wind_from_direction": wind_from}},
                        "next_1_hours": {"summary": {"symbol_code": symbol_1h}, "details": d1},
                        "next_6_hours": {"summary": {"symbol_code": symbol_6h}, "details": {}},
                    },
                }
            ]
        }
    }


def test_metno_parse_and_risk_mapping():
    from minchu.weather import metno_risk, parse_metno

    obs = parse_metno(_metno_sample("heavyrainandthunder", wind=10.0, wind_from=270))
    assert obs["symbol_1h"] == "heavyrainandthunder" and obs["wind_kmh"] == 36.0 and obs["temp_c"] == 29.0
    assert parse_metno({"properties": {"timeseries": []}}) is None and parse_metno({}) is None
    assert metno_risk("heavyrainandthunder", None, None) >= 0.9
    assert metno_risk("lightrainshowersandthunder_day", None, None) >= 0.5  # becomes a storm cell
    assert metno_risk("clearsky_day", "rainandthunder", None) < 0.5  # thunder only in the 6 h outlook: potential, not a cell
    assert metno_risk("clearsky_day", "clearsky_day", None) == 0.0
    assert metno_risk("cloudy", None, 80) >= 0.5  # probability field, when MET provides it


def test_live_weather_falls_back_to_metno_when_open_meteo_is_rate_limited(monkeypatch):
    import asyncio
    from datetime import datetime

    import httpx

    from minchu import weather
    from minchu.weather import LiveWeather

    async def rate_limited(self, now):
        raise httpx.HTTPStatusError("429 Too Many Requests", request=httpx.Request("GET", "https://api.open-meteo.com"), response=httpx.Response(429))

    async def fake_point(client, lat, lon):
        stormy = 15.2 <= lat <= 15.8 and 76.0 <= lon <= 76.6  # a thunderstorm over the south-west corner
        return weather.parse_metno(_metno_sample("heavyrainandthunder" if stormy else "partlycloudy_day", wind=8.0, wind_from=250.0))

    monkeypatch.setattr(LiveWeather, "_refresh_open_meteo", rate_limited)
    monkeypatch.setattr(weather, "metno_point", fake_point)
    lw = LiveWeather((15.0, 16.2, 75.8, 77.0), step=0.25)
    asyncio.get_event_loop_policy().new_event_loop().run_until_complete(lw.refresh(datetime(2026, 11, 29, 17, 0)))
    assert lw.source == "met.no"
    assert lw.cells, "the thunderstorm in the fallback feed should become a cell"
    c = lw.cells[0]
    assert 15.0 <= c.lat <= 16.2 and 75.8 <= c.lon <= 77.0 and c.speed_kmh >= 5 and c.source == "live"


def test_live_weather_prefers_open_meteo_when_it_works(monkeypatch):
    import asyncio
    from datetime import datetime

    from minchu import weather
    from minchu.weather import LiveWeather

    async def ok(self, now):
        self.updated_at = now

    async def must_not_call(client, lat, lon):
        raise AssertionError("MET Norway must not be used while Open-Meteo works")

    monkeypatch.setattr(LiveWeather, "_refresh_open_meteo", ok)
    monkeypatch.setattr(weather, "metno_point", must_not_call)
    lw = LiveWeather((15.0, 16.2, 75.8, 77.0), step=0.25)
    asyncio.get_event_loop_policy().new_event_loop().run_until_complete(lw.refresh(datetime(2026, 11, 29, 17, 0)))
    assert lw.source == "open-meteo"
