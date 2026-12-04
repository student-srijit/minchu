"""Field safety clock (/api/forecast) and /api/speak. All upstream HTTP is faked (httpx.MockTransport) with the real
shapes of Open-Meteo's hourly API and MET Norway's locationforecast/complete."""

import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from minchu import forecast, tts
from minchu.ratelimit import RateLimiter

IST = forecast.IST
NOW = datetime(2026, 12, 4, 13, 20, tzinfo=IST)
_REAL_CLIENT = httpx.AsyncClient  # always wrap the real client so a later mock replaces an earlier one


class Upstream:
    """A fake Open-Meteo + MET Norway. `om` / `met` set how each answers; `calls` counts the requests."""

    def __init__(self):
        self.om_status = 200
        self.om_hours = 48
        self.om_over = {}  # hour offset from 2026-12-04T00:00 -> dict of field overrides
        self.met_status = 200
        self.met_thunder = set()  # IST hours (datetime) that carry a thunder symbol
        self.met_outlook = set()  # IST hours whose 6-hour outlook carries thunder
        self.met_expires = None
        self.calls = {"om": 0, "met": 0}
        self.met_requests = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.open-meteo.com":
            self.calls["om"] += 1
            if self.om_status != 200:
                return httpx.Response(self.om_status, json={"reason": "fake"})
            return httpx.Response(200, json=self._om())
        if request.url.host == "api.met.no":
            self.calls["met"] += 1
            self.met_requests.append(request)
            if self.met_status != 200:
                return httpx.Response(self.met_status, text="down")
            headers = {"Last-Modified": "Fri, 04 Dec 2026 07:00:00 GMT"}
            if self.met_expires:
                headers["Expires"] = self.met_expires
            return httpx.Response(200, json=self._met(), headers=headers)
        return httpx.Response(404)

    def _om(self):
        n = self.om_hours
        start = datetime(2026, 12, 4, 0, 0)
        cols = {k: [] for k in ("weather_code", "cape", "precipitation", "temperature_2m", "wind_gusts_10m", "relative_humidity_2m", "lightning_potential")}
        times = []
        for i in range(n):
            base = {"weather_code": 1, "cape": 100.0, "precipitation": 0.0, "temperature_2m": 28.0, "wind_gusts_10m": 15.0, "relative_humidity_2m": 50.0, "lightning_potential": None}
            base.update(self.om_over.get(i, {}))
            times.append((start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M"))
            for k in cols:
                cols[k].append(base[k])
        return {"latitude": 15.5, "longitude": 76.9, "utc_offset_seconds": 19800, "hourly": {"time": times, **cols}}

    def _met(self):
        entries = []
        t = datetime(2026, 12, 3, 18, 0, tzinfo=timezone.utc)  # 23:30 IST on the 3rd
        for _ in range(60):
            ist_hour = t.astimezone(IST).replace(minute=0)
            sym1 = "rainandthunder" if ist_hour in self.met_thunder else "partlycloudy_day"
            sym6 = "rainandthunder" if ist_hour in self.met_outlook else "clearsky_day"
            entries.append(
                {
                    "time": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "data": {
                        "instant": {"details": {"air_temperature": 27.4, "relative_humidity": 55.0, "wind_speed_of_gust": 5.0}},
                        "next_1_hours": {"summary": {"symbol_code": sym1}, "details": {"precipitation_amount": 0.4 if sym1 != "partlycloudy_day" else 0.0}},
                        "next_6_hours": {"summary": {"symbol_code": sym6}, "details": {}},
                    },
                }
            )
            t += timedelta(hours=1)
        return {"properties": {"timeseries": entries}}


@pytest.fixture()
def up(monkeypatch):
    u = Upstream()

    def factory(*a, **kw):
        kw.pop("transport", None)
        return _REAL_CLIENT(*a, transport=httpx.MockTransport(u.handler), **kw)

    monkeypatch.setattr(httpx, "AsyncClient", factory)
    monkeypatch.setattr(forecast, "now_ist", lambda: NOW)
    forecast.clear_cache()
    yield u
    forecast.clear_cache()


@pytest.fixture()
def client(seeded, up, monkeypatch):
    from minchu import routes_forecast
    from minchu.main import create_app

    monkeypatch.setattr(routes_forecast, "_speak_limit", RateLimiter(60, 3600))
    with TestClient(create_app()) as c:
        time.sleep(0.2)
        yield c


# ------------------------------------------------------------------ Open-Meteo, the happy path
def test_open_meteo_forecast_shape_and_summary(client, up):
    up.om_over = {15: {"weather_code": 95, "precipitation": 3.2}, 16: {"weather_code": 95}, 17: {"weather_code": 96}, 14: {"cape": 1600.0, "precipitation": 0.3}}
    r = client.get("/api/forecast?village_id=5")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["village_id"] == 5 and d["source"] == "open-meteo" and d["basis"] == "model forecast"
    assert d["generated_at"].startswith("2026-12-04T13:20:00") and d["generated_at"].endswith("+05:30")
    h = d["hours"]
    assert len(h) == 24 and h[0]["time_ist"] == "2026-12-04T13:00" and h[23]["time_ist"] == "2026-12-05T12:00"
    assert set(h[0]) == {"time_ist", "risk", "level", "thunder", "cape", "precip_mm", "temp_c", "gust_kmh"}
    by = {x["time_ist"][11:13]: x for x in h[:11]}
    assert by["15"]["thunder"] is True and by["15"]["level"] == "severe" and by["15"]["risk"] >= 0.85
    assert by["14"]["level"] == "moderate"  # CAPE 1600 with a little rain: energy plus moisture
    assert by["13"]["level"] == "low" and by["13"]["thunder"] is False and by["13"]["temp_c"] == 28.0
    s = d["summary"]
    assert s["peak"] == {"time_ist": "2026-12-04T17:00", "risk": 0.92, "level": "severe"}
    assert s["safe_until"] == "14:00"  # the moderate hour is the first bad one
    assert s["leave_field_by"] == "14:15" and s["urgent"] is False
    assert set(s["text"]) == {"kn", "hi", "te", "en"}


def test_the_leave_by_time_is_45_minutes_before_the_first_high_hour(client, up):
    up.om_over = {15: {"weather_code": 95}}
    s = client.get("/api/forecast?village_id=5").json()["summary"]
    assert s["leave_field_by"] == "14:15" and s["urgent"] is False and s["safe_until"] == "15:00"
    assert s["text"]["en"].startswith("Thunderstorm likely from 15:00. Be out of the field by 14:15.")
    assert s["best_window"] == {"start": "16:00", "end": "19:00"}  # the longest quiet daylight stretch is after the storm


def test_the_summary_adds_the_safe_window_when_it_comes_before_the_storm(client, up):
    up.om_over = {15: {"weather_code": 95}, 16: {"weather_code": 95}, 17: {"weather_code": 95}}
    s = client.get("/api/forecast?village_id=5").json()["summary"]
    assert s["best_window"] == {"start": "13:20", "end": "15:00"}
    assert s["text"]["en"] == "Thunderstorm likely from 15:00. Be out of the field by 14:15. Safest time to work: 13:20 to 15:00."
    for lang in ("kn", "hi", "te"):
        assert "13:20" in s["text"][lang] and "15:00" in s["text"][lang] and "14:15" in s["text"][lang]


def test_a_quiet_day_has_no_peak_and_says_so(client, up):
    d = client.get("/api/forecast?village_id=5").json()
    s = d["summary"]
    assert s["peak"] is None and s["safe_until"] is None and s["leave_field_by"] is None
    assert s["best_window"] == {"start": "13:20", "end": "19:00"}
    assert s["text"]["en"].startswith("No thunderstorm is expected")
    assert all(h["level"] == "low" for h in d["hours"])


# ------------------------------------------------------------------ fallbacks
def test_falls_back_to_met_norway_when_open_meteo_refuses(client, up):
    up.om_status = 429
    up.met_thunder = {datetime(2026, 12, 4, 16, 0, tzinfo=IST)}
    r = client.get("/api/forecast?village_id=5")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["source"] == "met.no" and "no storm-energy" in d["note"]
    by = {x["time_ist"][11:13]: x for x in d["hours"][:6]}
    assert by["16"]["thunder"] is True and by["16"]["risk"] >= 0.85 and by["16"]["cape"] is None
    assert by["13"]["level"] == "low" and by["13"]["gust_kmh"] == 18.0  # 5 m/s
    assert d["summary"]["leave_field_by"] == "15:15"
    assert up.calls == {"om": 1, "met": 1}


def test_a_thunder_outlook_in_the_six_hour_symbol_is_a_moderate_heads_up(client, up):
    up.om_status = 500
    up.met_outlook = {datetime(2026, 12, 4, 15, 0, tzinfo=IST)}
    d = client.get("/api/forecast?village_id=5").json()
    h = {x["time_ist"][11:13]: x for x in d["hours"][:5]}
    assert h["15"]["level"] == "moderate" and h["15"]["thunder"] is False
    assert d["summary"]["safe_until"] == "15:00" and d["summary"]["leave_field_by"] is None


def test_open_meteo_with_a_gap_in_the_window_is_not_used(client, up):
    up.om_hours = 20  # ends before the 24 hours we need: incomplete, so fall back
    d = client.get("/api/forecast?village_id=5").json()
    assert d["source"] == "met.no"


def test_both_sources_down_is_a_503_and_nothing_is_invented(client, up):
    up.om_status, up.met_status = 429, 503
    r = client.get("/api/forecast?village_id=5")
    assert r.status_code == 503 and "weather source" in r.json()["detail"]
    assert "hours" not in r.json()
    before = dict(up.calls)
    assert client.get("/api/forecast?village_id=5").status_code == 503  # the failure is remembered briefly
    assert up.calls == before


def test_unknown_village_is_404_and_missing_id_is_422(client, up):
    assert client.get("/api/forecast?village_id=99999").status_code == 404
    assert client.get("/api/forecast").status_code == 422
    assert client.get("/api/forecast?village_id=0").status_code == 422
    assert up.calls == {"om": 0, "met": 0}


# ------------------------------------------------------------------ caching
def test_a_village_cell_is_fetched_once_per_fifteen_minutes(client, up):
    assert client.get("/api/forecast?village_id=5").status_code == 200
    assert client.get("/api/forecast?village_id=5").status_code == 200
    assert up.calls["om"] == 1
    for e in forecast._cache.values():  # fifteen minutes later
        e["at"] -= forecast.CACHE_TTL + 1
    assert client.get("/api/forecast?village_id=5").status_code == 200
    assert up.calls["om"] == 2


def test_villages_in_the_same_cell_share_one_fetch(client, up):
    from minchu import api

    v = api.core.villages
    a, b = dict(v[5]), dict(v[6])
    a["lat"], a["lon"] = 15.52, 76.91  # two villages 3 km apart, well inside one 0.1 degree cell
    b["lat"], b["lon"] = 15.54, 76.93
    assert round(a["lat"], 1) == round(b["lat"], 1) and round(a["lon"], 1) == round(b["lon"], 1)
    import asyncio

    async def go():
        await forecast.forecast_for(a)
        await forecast.forecast_for(b)

    asyncio.get_event_loop_policy().new_event_loop().run_until_complete(go())
    assert up.calls["om"] == 1


def test_met_norways_expires_header_is_honoured(client, up):
    up.om_status = 429
    up.met_expires = (datetime.now(timezone.utc) + timedelta(hours=1)).strftime("%a, %d %b %Y %H:%M:%S GMT")
    assert client.get("/api/forecast?village_id=5").json()["source"] == "met.no"
    forecast._cache.clear()  # our own 15-minute layer is gone, MET's Expires has not passed
    assert client.get("/api/forecast?village_id=5").json()["source"] == "met.no"
    assert up.calls["met"] == 1, "MET Norway asked us not to call again before Expires"


def test_met_norway_gets_an_if_modified_since_after_it_expires(client, up):
    up.om_status = 429
    up.met_expires = "Mon, 01 Jan 2024 00:00:00 GMT"  # already expired
    client.get("/api/forecast?village_id=5")
    forecast._cache.clear()
    client.get("/api/forecast?village_id=5")
    assert up.calls["met"] == 2
    assert up.met_requests[1].headers["If-Modified-Since"] == "Fri, 04 Dec 2026 07:00:00 GMT"
    assert "User-Agent" in up.met_requests[0].headers and "minchu" in up.met_requests[0].headers["User-Agent"].lower()


# ------------------------------------------------------------------ the maths, on its own
def mk(now, risks):
    """24 hours from now's hour; risks = {offset: risk}, everything else 0."""
    start = now.replace(minute=0, second=0, microsecond=0)
    out = []
    for i in range(24):
        r = risks.get(i, 0.0)
        out.append({"time_ist": (start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:00"), "risk": r, "level": forecast.level_for(r), "thunder": r >= 0.85, "cape": None, "precip_mm": None, "temp_c": None, "gust_kmh": None})
    return out


def ist(h, m=0, day=4):
    return datetime(2026, 12, day, h, m, tzinfo=IST)


def test_level_thresholds():
    assert [forecast.level_for(x) for x in (0, 0.249, 0.25, 0.499, 0.5, 0.799, 0.8, 1.0)] == ["low", "low", "moderate", "moderate", "high", "high", "severe", "severe"]


def test_hourly_risk_rules_for_open_meteo():
    r = forecast.risk_open_meteo
    assert r(95, 0, 0, 0, None) == (0.85, True) and r(96, 0, 0, 0, None) == (0.92, True) and r(99, None, None, None, None) == (1.0, True)
    assert r(1, 3000, 1.0, 50, None) == (0.8, False)  # energy and rain: severe-ish, but not a "thunder" hour
    assert r(1, 3000, 0.0, 50, None) == (0.25, False)  # dry energy alone does not make a storm
    assert r(1, 1500, 0.0, 85, None) == (0.4, False)  # humidity counts as support
    assert r(61, 1500, 0.0, 40, None) == (0.4, False)  # a rain code counts as support
    assert r(1, 0, 0, 0, 1350) == (0.9, False) and r(1, 0, 0, 0, 300) == (0.2, False)  # lightning potential, when the model has one
    assert r(None, None, None, None, None) == (0.0, False)


def test_summary_all_low_before_the_daylight_window_ends():
    now = ist(8, 10)
    s = forecast.summarize(mk(now, {}), now)
    assert s["peak"] is None and s["safe_until"] is None and s["leave_field_by"] is None and s["urgent"] is False
    assert s["best_window"] == {"start": "08:10", "end": "19:00"}
    assert s["text"]["en"].startswith("No thunderstorm is expected")


def test_summary_moderate_later_is_a_heads_up_not_a_leave_time():
    now = ist(8, 10)
    s = forecast.summarize(mk(now, {7: 0.3}), now)  # 15:00 moderate
    assert s["safe_until"] == "15:00" and s["leave_field_by"] is None
    assert s["peak"] == {"time_ist": "2026-12-04T15:00", "risk": 0.3, "level": "moderate"}
    assert s["text"]["en"].startswith("Thunderclouds may build around 15:00.") and "Safest time to work: 08:10 to 15:00." in s["text"]["en"]


def test_summary_leave_time_only_when_a_high_hour_exists():
    now = ist(8, 10)
    s = forecast.summarize(mk(now, {3: 0.6}), now)  # 11:00 high
    assert s["leave_field_by"] == "10:15" and s["urgent"] is False and s["safe_until"] == "11:00"
    s = forecast.summarize(mk(now, {3: 0.49}), now)
    assert s["leave_field_by"] is None


def test_summary_urgent_when_the_leave_time_has_already_passed():
    now = ist(8, 40)
    for risks in ({0: 0.9}, {1: 0.9}):  # high now, or in 20 minutes (45 min before 09:00 is already past)
        s = forecast.summarize(mk(now, risks), now)
        assert s["urgent"] is True and s["leave_field_by"] == "08:40" and s["safe_until"] in (None, "09:00")
        assert s["text"]["en"].startswith("Lightning risk is high right now.")


def test_summary_moderate_now_has_no_safe_window_and_a_calm_warning():
    now = ist(10, 5)
    s = forecast.summarize(mk(now, {0: 0.3, 1: 0.3}), now)
    assert s["safe_until"] is None and s["leave_field_by"] is None
    assert s["text"]["en"].startswith("Thunder is possible right now.")


def test_summary_looks_only_at_today_for_the_leave_time_but_the_peak_can_be_tomorrow():
    now = ist(22, 10)
    risks = {4: 0.95}  # 02:00 tomorrow
    s = forecast.summarize(mk(now, risks), now)
    assert s["leave_field_by"] is None and s["safe_until"] is None and s["best_window"] is None  # nothing of today's daylight is left
    assert s["peak"]["time_ist"] == "2026-12-05T02:00" and s["peak"]["level"] == "severe"
    assert s["text"]["en"].startswith("No thunderstorm is expected for the rest of today")


def test_summary_best_window_is_the_longest_quiet_run_and_ties_go_to_the_earliest():
    now = ist(6, 0)
    # hours 06..18: bad at 09 and 12; runs are 06-08 (3), 10-11 (2), 13-18 (6)
    s = forecast.summarize(mk(now, {3: 0.3, 6: 0.3}), now)
    assert s["best_window"] == {"start": "13:00", "end": "19:00"}
    # a tie: bad at 09 and 12 and 15; runs 06-08 (3), 10-11 (2), 13-14 (2), 16-18 (3) -> the earlier 3-run wins
    s = forecast.summarize(mk(now, {3: 0.3, 6: 0.3, 9: 0.3}), now)
    assert s["best_window"] == {"start": "06:00", "end": "09:00"}


def test_peak_keeps_the_first_of_equal_hours():
    now = ist(8, 0)
    s = forecast.summarize(mk(now, {2: 0.6, 5: 0.6}), now)
    assert s["peak"]["time_ist"] == "2026-12-04T10:00"


def test_every_message_exists_in_four_languages_with_no_unfilled_placeholder():
    for key, langs in forecast.TEXT.items():
        assert set(langs) == {"kn", "hi", "te", "en"}, key
        out = {l: t.format(t="15:00", l="14:15") for l, t in langs.items()}
        assert all(v and "{" not in v for v in out.values()), key
    assert set(forecast.BEST) == {"kn", "hi", "te", "en"}
    kn = forecast.TEXT["high_later"]["kn"].format(t="15:00", l="14:15")
    assert any("ಀ" <= ch <= "೿" for ch in kn)  # real Kannada script
    assert any("ఀ" <= ch <= "౿" for ch in forecast.TEXT["high_later"]["te"])
    assert any("ऀ" <= ch <= "ॿ" for ch in forecast.TEXT["high_later"]["hi"])


# ------------------------------------------------------------------ /api/speak
def test_speak_returns_a_cached_audio_clip(client, monkeypatch):
    seen = []

    async def fake(text, lang):
        seen.append((text, lang))
        return "/audio/abc123.mp3", "gtts"

    monkeypatch.setattr(tts, "synthesize", fake)
    r = client.post("/api/speak", json={"text": "  ಇಂದು ಗುಡುಗು ಬರಬಹುದು  ", "language": "kn"})
    assert r.status_code == 200 and r.json() == {"audio_url": "/audio/abc123.mp3", "provider": "gtts"}
    assert seen == [("ಇಂದು ಗುಡುಗು ಬರಬಹುದು", "kn")]
    assert client.post("/api/speak", json={"text": "Hello"}).status_code == 200  # language defaults to Kannada
    assert seen[-1] == ("Hello", "kn")


def test_speak_rejects_long_empty_and_unknown_language(client, monkeypatch):
    async def fake(text, lang):
        return "/audio/x.mp3", "gtts"

    monkeypatch.setattr(tts, "synthesize", fake)
    assert client.post("/api/speak", json={"text": "x" * 600, "language": "en"}).status_code == 200
    assert client.post("/api/speak", json={"text": "x" * 601, "language": "en"}).status_code == 422
    assert client.post("/api/speak", json={"text": "", "language": "en"}).status_code == 422
    assert client.post("/api/speak", json={"text": "   ", "language": "en"}).status_code == 422
    assert client.post("/api/speak", json={"text": "hi", "language": "fr"}).status_code == 422
    assert client.post("/api/speak", json={}).status_code == 422


def test_speak_is_rate_limited_per_address(client, monkeypatch):
    from minchu import routes_forecast

    async def fake(text, lang):
        return "/audio/x.mp3", "gtts"

    monkeypatch.setattr(tts, "synthesize", fake)
    monkeypatch.setattr(routes_forecast, "_speak_limit", RateLimiter(3, 3600))
    codes = [client.post("/api/speak", json={"text": "hello", "language": "en"}).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    other = client.post("/api/speak", json={"text": "hello", "language": "en"}, headers={"X-Forwarded-For": "203.0.113.9"})
    assert other.status_code == 200  # a different address has its own allowance


def test_speak_says_so_when_no_voice_is_available(client, monkeypatch):
    async def fake(text, lang):
        return None, "none"

    monkeypatch.setattr(tts, "synthesize", fake)
    r = client.post("/api/speak", json={"text": "hello", "language": "en"})
    assert r.status_code == 503 and "not available" in r.json()["detail"]
