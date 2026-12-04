"""Field safety clock: a 24-hour lightning-risk forecast for one village, in plain words.

Data (both free, no key): Open-Meteo hourly forecast first; MET Norway hourly timeseries when Open-Meteo
refuses us (HTTP 429 on shared cloud IPs) or is down. If neither answers, the caller gets
ForecastUnavailable (HTTP 503). Nothing is ever invented.

This is a MODEL FORECAST of thunderstorm conditions, not observed lightning. Treat it as "how likely is thunder
near this village in each hour", never as strike detection.

How an hour's risk (0..1) is scored (all numbers are heuristics, written here so they can be argued with):

  Open-Meteo
    * a thunderstorm weather code: 95 -> 0.85, 96 -> 0.92, 99 -> 1.0 (these dominate: always "severe")
    * CAPE (convective energy, J/kg): c = clamp(CAPE / 3000, 0..1).
        - with support (rain >= 0.2 mm in the hour, or humidity >= 80 %, or a rain/shower weather code >= 51):
          0.80 * c, because energy plus moisture is how storms actually build;
        - without support: 0.25 * c, because dry energy alone usually does not make a storm
          (the project's own storm history shows high CAPE on its own over-warns).
    * Lightning Potential Index, only if the model returns one: min(0.9, LPI / 1500).
    The hour's risk is the largest of these.
  MET Norway (no CAPE, no weather code)
    * "thunder" in the hour's symbol -> 0.85 ("heavy" thunder 0.95)
    * "thunder" only in the 6-hour outlook symbol -> 0.35 (a potential: "moderate")
    * otherwise 0. So this fallback can only warn about thunder the model already shows; it cannot see energy
      building, and the response says so in `note`.

Levels: low < 0.25 <= moderate < 0.5 <= high < 0.8 <= severe.

Summary, computed over TODAY's remaining hours (the calendar day, IST, of the first hour) so that "leave the field
by 14:15" is never ambiguous; the 24 `hours` themselves may run into tomorrow:
    peak            the highest-risk hour of the whole 24 h window; null when even that is "low" (nothing to flag)
    safe_until      start of the first moderate-or-worse hour later today; null if risk is already moderate+ now
                    or never gets there today
    leave_field_by  45 minutes before the first high-or-severe hour today; if that moment has passed, the current
                    time (and `urgent` is true); null if no high-risk hour exists today
    best_window     the longest run of consecutive low hours between 06:00 and 19:00 IST (from now on), earliest
                    wins a tie; null if there is none
    text            one or two plain sentences in kn / hi / te / en
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from . import weather

log = logging.getLogger("minchu.forecast")

IST = timezone(timedelta(hours=5, minutes=30))
OPEN_METEO = weather.OPEN_METEO
HOURLY = "weather_code,cape,precipitation,temperature_2m,wind_gusts_10m,relative_humidity_2m,lightning_potential"
CACHE_TTL = 900.0  # seconds a village-cell forecast is reused (15 min)
FAIL_TTL = 60.0  # a double failure is remembered briefly so a dead upstream is not hammered
LEAVE_BEFORE = timedelta(minutes=45)
THUNDER_CODES = {95: 0.85, 96: 0.92, 99: 1.0}


class ForecastUnavailable(Exception):
    """Neither Open-Meteo nor MET Norway could give 24 usable hours."""


def now_ist() -> datetime:
    """Current time in IST (a function so tests can fix the clock)."""
    return datetime.now(IST)


# --------------------------------------------------------------------------- risk
def clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


def level_for(risk: float) -> str:
    if risk < 0.25:
        return "low"
    if risk < 0.5:
        return "moderate"
    if risk < 0.8:
        return "high"
    return "severe"


def risk_open_meteo(code: int | None, cape: float | None, precip: float | None, humidity: float | None, lpi: float | None) -> tuple[float, bool]:
    """(risk 0..1, thunder?) for one Open-Meteo hour."""
    thunder = code in THUNDER_CODES
    risk = THUNDER_CODES.get(code, 0.0) if code is not None else 0.0
    c = clamp((cape or 0.0) / 3000.0)
    supported = (precip or 0.0) >= 0.2 or (humidity or 0.0) >= 80.0 or (code or 0) >= 51
    risk = max(risk, (0.80 if supported else 0.25) * c)
    if lpi is not None:
        risk = max(risk, min(0.9, float(lpi) / 1500.0))
    return round(clamp(risk), 3), thunder


def _round(x: float | None, nd: int = 1) -> float | None:
    return None if x is None else round(float(x), nd)


# --------------------------------------------------------------------------- upstream parsing
def parse_open_meteo(data: dict) -> list[dict]:
    """Open-Meteo hourly arrays (timezone=Asia/Kolkata, so the times are IST) -> per-hour dicts. Hours with no data
    at all are left out, so the caller can tell the window is incomplete instead of reading zeros."""
    h = data["hourly"]
    times = h["time"]
    n = len(times)

    def col(name: str) -> list:
        return h.get(name) or [None] * n

    code, cape, rain, temp, gust, rh, lpi = (col(k) for k in ("weather_code", "cape", "precipitation", "temperature_2m", "wind_gusts_10m", "relative_humidity_2m", "lightning_potential"))
    out = []
    for i, ts in enumerate(times):
        if code[i] is None and cape[i] is None and rain[i] is None and temp[i] is None:
            continue
        risk, thunder = risk_open_meteo(None if code[i] is None else int(code[i]), cape[i], rain[i], rh[i], lpi[i])
        out.append(
            {
                "t": datetime.fromisoformat(ts).replace(tzinfo=IST, minute=0, second=0, microsecond=0),
                "risk": risk,
                "thunder": thunder,
                "cape": _round(cape[i], 0),
                "precip_mm": _round(rain[i], 1),
                "temp_c": _round(temp[i], 1),
                "gust_kmh": _round(gust[i], 0),
            }
        )
    return out


def parse_met(data: dict) -> list[dict]:
    """MET Norway locationforecast/complete -> per-hour dicts (only the hourly-resolution entries)."""
    out = []
    for e in data["properties"]["timeseries"]:
        d = e.get("data", {})
        n1 = d.get("next_1_hours")
        if not n1:
            continue  # beyond the hourly part of the forecast
        # MET stamps are on UTC hours, which are :30 in IST; each IST hour gets exactly one entry, filed under its floor
        t = datetime.fromisoformat(e["time"].replace("Z", "+00:00")).astimezone(IST)
        inst = d.get("instant", {}).get("details", {})
        sym1 = (n1.get("summary") or {}).get("symbol_code")
        sym6 = ((d.get("next_6_hours") or {}).get("summary") or {}).get("symbol_code")
        risk = weather.metno_risk(sym1, sym6, (n1.get("details") or {}).get("probability_of_thunder"))
        gust_ms = inst.get("wind_speed_of_gust")
        out.append(
            {
                "t": t.replace(minute=0, second=0, microsecond=0),
                "risk": risk,
                "thunder": "thunder" in (sym1 or "").lower(),
                "cape": None,
                "precip_mm": _round((n1.get("details") or {}).get("precipitation_amount"), 1),
                "temp_c": _round(inst.get("air_temperature"), 1),
                "gust_kmh": None if gust_ms is None else _round(gust_ms * 3.6, 0),
            }
        )
    return out


# --------------------------------------------------------------------------- the 24-hour window
def window(raw: list[dict], now: datetime) -> list[dict] | None:
    """24 consecutive hours starting at the current IST hour, or None if any is missing."""
    by_t = {r["t"]: r for r in raw}
    start = now.astimezone(IST).replace(minute=0, second=0, microsecond=0)
    hours = []
    for i in range(24):
        r = by_t.get(start + timedelta(hours=i))
        if r is None:
            return None
        hours.append(
            {
                "time_ist": r["t"].strftime("%Y-%m-%dT%H:00"),
                "risk": r["risk"],
                "level": level_for(r["risk"]),
                "thunder": bool(r["thunder"]),
                "cape": r["cape"],
                "precip_mm": r["precip_mm"],
                "temp_c": r["temp_c"],
                "gust_kmh": r["gust_kmh"],
            }
        )
    return hours


# --------------------------------------------------------------------------- the words
TEXT = {
    "clear": {
        "kn": "ಇಂದು ಉಳಿದ ಸಮಯ ಗುಡುಗು-ಮಿಂಚಿನ ಸಾಧ್ಯತೆ ಇಲ್ಲ. ಹೊಲದ ಕೆಲಸಕ್ಕೆ ಒಳ್ಳೆಯ ಸಮಯ.",
        "hi": "आज बाकी समय बिजली-आंधी की संभावना नहीं है। खेत के काम का अच्छा समय है।",
        "te": "ఈ రోజు మిగిలిన సమయంలో ఉరుములు, పిడుగుల అవకాశం లేదు. పొలం పనికి మంచి సమయం.",
        "en": "No thunderstorm is expected for the rest of today. A good time for field work.",
    },
    "moderate_later": {
        "kn": "{t} ಹೊತ್ತಿಗೆ ಮೋಡ ಕವಿದು ಗುಡುಗು ಬರಬಹುದು. ಆಕಾಶದ ಮೇಲೆ ಗಮನವಿರಲಿ, ಹೊರಡಲು ಸಿದ್ಧರಾಗಿರಿ.",
        "hi": "{t} के आसपास बादल बनकर गरज सकती है। आसमान पर नज़र रखें और निकलने के लिए तैयार रहें।",
        "te": "{t} సమయానికి మబ్బులు పట్టి ఉరుములు రావచ్చు. ఆకాశంపై కన్ను వేసి ఉంచండి, బయలుదేరడానికి సిద్ధంగా ఉండండి.",
        "en": "Thunderclouds may build around {t}. Watch the sky and be ready to leave.",
    },
    "moderate_now": {
        "kn": "ಈಗ ಗುಡುಗು-ಮಿಂಚಿನ ಸಾಧ್ಯತೆ ಇದೆ. ಎಚ್ಚರದಿಂದಿರಿ; ಗುಡುಗಿದರೆ ಬಯಲು ಮತ್ತು ಮರದ ಕೆಳಗಿನಿಂದ ದೂರವಿರಿ.",
        "hi": "अभी बिजली गिरने की संभावना है। सतर्क रहें; गरज सुनें तो खुले में और पेड़ के नीचे न रहें।",
        "te": "ఇప్పుడు ఉరుములు వచ్చే అవకాశం ఉంది. అప్రమత్తంగా ఉండండి; ఉరుములు వినిపిస్తే బయలు ప్రదేశంలో, చెట్ల కింద ఉండకండి.",
        "en": "Thunder is possible right now. Stay alert; if it rumbles, stay out of open ground and away from trees.",
    },
    "high_later": {
        "kn": "{t} ರಿಂದ ಗುಡುಗು-ಮಿಂಚು ಬರುವ ಸಾಧ್ಯತೆ ಹೆಚ್ಚು. {l} ರೊಳಗೆ ಹೊಲದಿಂದ ಹೊರಡಿ.",
        "hi": "{t} से आंधी-बिजली की संभावना अधिक है। {l} तक खेत से निकल जाएँ।",
        "te": "{t} నుండి ఉరుములు, పిడుగులు పడే అవకాశం ఎక్కువ. {l} లోపు పొలం నుండి బయలుదేరండి.",
        "en": "Thunderstorm likely from {t}. Be out of the field by {l}.",
    },
    "urgent": {
        "kn": "ಈಗಲೇ ಗುಡುಗು-ಮಿಂಚಿನ ಅಪಾಯ ಹೆಚ್ಚು. ತಕ್ಷಣ ಹೊಲದಿಂದ ಹೊರಟು ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಹೋಗಿ.",
        "hi": "अभी बिजली का ख़तरा ज़्यादा है। तुरंत खेत से निकलकर पक्की इमारत में जाएँ।",
        "te": "ఇప్పుడే పిడుగుల ప్రమాదం ఎక్కువ. వెంటనే పొలం నుండి బయలుదేరి పక్కా భవనానికి వెళ్లండి.",
        "en": "Lightning risk is high right now. Leave the field at once and go to a pucca building.",
    },
}
BEST = {
    "kn": "ಕೆಲಸಕ್ಕೆ ಸುರಕ್ಷಿತ ಸಮಯ: {s} ರಿಂದ {e}.",
    "hi": "काम के लिए सुरक्षित समय: {s} से {e}।",
    "te": "పనికి సురక్షిత సమయం: {s} నుండి {e}.",
    "en": "Safest time to work: {s} to {e}.",
}


def _hhmm(iso_hour: str) -> str:
    return iso_hour[11:16]


def summarize(hours: list[dict], now: datetime) -> dict:
    """The farmer's summary (see the module docstring for every rule)."""
    now = now.astimezone(IST)
    day = hours[0]["time_ist"][:10]
    today = [h for h in hours if h["time_ist"][:10] == day]

    top = max(hours, key=lambda h: h["risk"])  # max() keeps the first of equals
    peak = None if top["level"] == "low" else {"time_ist": top["time_ist"], "risk": top["risk"], "level": top["level"]}

    first_bad = next((i for i, h in enumerate(today) if h["level"] != "low"), None)
    first_high = next((i for i, h in enumerate(today) if h["level"] in ("high", "severe")), None)

    safe_until = _hhmm(today[first_bad]["time_ist"]) if first_bad not in (None, 0) else None

    leave_field_by, urgent = None, False
    if first_high is not None:
        t_high = datetime.fromisoformat(today[first_high]["time_ist"]).replace(tzinfo=IST)
        target = t_high - LEAVE_BEFORE
        if target <= now:
            leave_field_by, urgent = now.strftime("%H:%M"), True
        else:
            leave_field_by = target.strftime("%H:%M")

    # longest run of low hours in 06:00-19:00 (today's hours are consecutive, so a run ends at the first other hour)
    runs, cur = [], []
    for h in today:
        if h["level"] == "low" and 6 <= int(h["time_ist"][11:13]) <= 18:
            cur.append(h)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    best = max(runs, key=len) if runs else None  # the earliest of equally long runs
    best_window = None
    if best:
        start_hour = datetime.fromisoformat(best[0]["time_ist"]).replace(tzinfo=IST)
        start = now if start_hour <= now else start_hour  # the first run may already have begun
        end = datetime.fromisoformat(best[-1]["time_ist"]).replace(tzinfo=IST) + timedelta(hours=1)
        best_window = {"start": start.strftime("%H:%M"), "end": end.strftime("%H:%M")}

    if urgent:
        key, params = "urgent", {}
    elif first_high is not None:
        key, params = "high_later", {"t": _hhmm(today[first_high]["time_ist"]), "l": leave_field_by}
    elif first_bad is not None:
        key = "moderate_now" if first_bad == 0 else "moderate_later"
        params = {"t": _hhmm(today[first_bad]["time_ist"])}
    else:
        key, params = "clear", {}
    bad_time = _hhmm(today[first_bad]["time_ist"]) if first_bad is not None else None
    add_best = key in ("high_later", "moderate_later") and best_window and bad_time and best_window["end"] <= bad_time
    text = {}
    for lang in ("kn", "hi", "te", "en"):
        s = TEXT[key][lang].format(**params)
        if add_best:
            s += " " + BEST[lang].format(s=best_window["start"], e=best_window["end"])
        text[lang] = s

    return {"peak": peak, "safe_until": safe_until, "best_window": best_window, "leave_field_by": leave_field_by, "urgent": urgent, "text": text}


# --------------------------------------------------------------------------- fetching and caching
_cache: dict[tuple[float, float], dict] = {}  # (lat, lon) rounded to 0.1 deg -> {at, ttl, source, raw | error}
_locks: dict[tuple[float, float], asyncio.Lock] = {}
_met_raw: dict[tuple[float, float], dict] = {}  # MET Norway's own Expires / If-Modified-Since cache


def clear_cache() -> None:
    _cache.clear()
    _locks.clear()
    _met_raw.clear()


async def _open_meteo(lat: float, lon: float) -> list[dict]:
    params = {"latitude": lat, "longitude": lon, "hourly": HOURLY, "timezone": "Asia/Kolkata", "forecast_days": 2}
    async with httpx.AsyncClient(timeout=15, headers=weather.UA) as client:
        r = await client.get(OPEN_METEO, params=params)
        if r.status_code == 400:  # a model that does not know one of the optional variables: ask without the optional one
            params["hourly"] = HOURLY.replace(",lightning_potential", "")
            r = await client.get(OPEN_METEO, params=params)
        r.raise_for_status()
        return parse_open_meteo(r.json())


async def _met(lat: float, lon: float) -> list[dict]:
    """MET Norway, reusing the API's Expires / If-Modified-Since contract like weather.metno_point does."""
    key = (round(lat, 4), round(lon, 4))
    now = datetime.now(timezone.utc)
    hit = _met_raw.get(key)
    if hit and hit["expires"] > now:
        return hit["series"]
    headers = {"If-Modified-Since": hit["modified"]} if hit and hit.get("modified") else {}
    async with httpx.AsyncClient(timeout=20, headers=weather.METNO_UA) as client:
        r = await client.get(weather.METNO, params={"lat": f"{key[0]:.4f}", "lon": f"{key[1]:.4f}"}, headers=headers)
    if r.status_code == 304 and hit:
        series = hit["series"]
    else:
        r.raise_for_status()
        series = parse_met(r.json())
    try:
        expires = parsedate_to_datetime(r.headers["Expires"])
    except (KeyError, TypeError, ValueError):
        expires = now  # no usable header: do not cache at this layer
    _met_raw[key] = {"expires": expires, "modified": r.headers.get("Last-Modified") or (hit or {}).get("modified"), "series": series}
    return series


async def _fetch(lat: float, lon: float) -> tuple[str, list[dict]]:
    reasons = []
    for name, fn in (("open-meteo", _open_meteo), ("met.no", _met)):
        try:
            raw = await fn(lat, lon)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            reasons.append(f"{name}: {exc.__class__.__name__}")
            log.warning("forecast: %s failed (%r)", name, exc)
            continue
        if window(raw, now_ist()) is None:
            reasons.append(f"{name}: incomplete data")
            continue
        return name, raw
    raise ForecastUnavailable("; ".join(reasons))


async def hours_for(lat: float, lon: float) -> tuple[str, list[dict]]:
    """(source, 24 hours) for the cell around (lat, lon). Cached 15 min; concurrent callers share one fetch."""
    cell = (round(lat, 1), round(lon, 1))

    def fresh() -> dict | None:
        e = _cache.get(cell)
        return e if e and time.monotonic() - e["at"] < e["ttl"] else None

    e = fresh()
    if e is None:
        lock = _locks.setdefault(cell, asyncio.Lock())
        async with lock:
            e = fresh()
            if e is None:
                try:
                    source, raw = await _fetch(*cell)
                    e = _cache[cell] = {"at": time.monotonic(), "ttl": CACHE_TTL, "source": source, "raw": raw}
                except ForecastUnavailable as exc:
                    e = _cache[cell] = {"at": time.monotonic(), "ttl": FAIL_TTL, "error": str(exc)}
    if "error" in e:
        raise ForecastUnavailable(e["error"])
    hours = window(e["raw"], now_ist())
    if hours is None:  # a very old cache entry that no longer covers the window: refetch next time
        _cache.pop(cell, None)
        raise ForecastUnavailable("forecast data has expired")
    return e["source"], hours


async def forecast_for(village: dict) -> dict:
    """The /api/forecast payload for one village record (id, name, name_kn, lat, lon)."""
    source, hours = await hours_for(village["lat"], village["lon"])
    now = now_ist()
    out = {
        "village_id": village["id"],
        "village": village["name"],
        "village_kn": village.get("name_kn", ""),
        "source": source,
        "basis": "model forecast",
        "generated_at": now.isoformat(timespec="seconds"),
        "hours": hours,
        "summary": summarize(hours, now),
    }
    if source == "met.no":
        out["note"] = "Backup weather feed: it shows thunder the model already predicts but has no storm-energy data, so it cannot warn early about building storms."
    return out
