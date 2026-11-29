"""Live mode: thunderstorm detection from Open-Meteo (free, no API key), with MET Norway
(also free, no key) as an automatic fallback when Open-Meteo refuses us (HTTP 429 on shared
cloud IPs) or is down.

Pulls current weather over a grid covering the pilot region, scores each grid
point for lightning risk (thunderstorm weather codes 95/96/99, CAPE,
precipitation), groups high-risk points into cells, and moves each cell with
the 700 hPa steering wind. Between refreshes cells are advected forward so the
nowcast stays continuous.
"""

from __future__ import annotations

import asyncio
import logging
import math
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import httpx
import numpy as np

from .geo import destination
from .storm import Cell, RiskGrid

log = logging.getLogger("minchu.weather")

OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
UA = {"User-Agent": "minchu/1.0 (lightning early warning)"}
THUNDER_CODES = {95: 0.85, 96: 0.95, 99: 1.0}

METNO = "https://api.met.no/weatherapi/locationforecast/2.0/complete"
# MET Norway terms require an identifying User-Agent with contact information (a website is accepted).
METNO_UA = {"User-Agent": "MinchuLightningWarning/1.0 github.com/student-srijit/minchu"}
# MET gives no CAPE and no pressure-level wind, so steering wind is approximated from the surface wind.
METNO_STEERING_FACTOR = 1.5
# (lat, lon) -> {"expires": datetime, "modified": str | None, "obs": dict}; honours the API Expires header
_metno_cache: dict[tuple[float, float], dict] = {}


def risk_score(code: float | None, cape: float | None, precip: float | None) -> float:
    """0..1 lightning risk for one grid point."""
    s = 0.0
    if code is not None and int(code) in THUNDER_CODES:
        s = THUNDER_CODES[int(code)]
    cape = cape or 0.0
    if cape >= 2500:
        s = max(s, 0.55)
    elif cape >= 1500:
        s = max(s, 0.42)
    elif cape >= 800:
        s = max(s, 0.25)
    elif cape >= 300:
        s = max(s, 0.1)
    if (precip or 0) >= 2.0 and cape >= 500:
        s = min(1.0, s + 0.15)
    return round(s, 3)


def metno_risk(symbol_1h: str | None, symbol_6h: str | None, p_thunder: float | None) -> float:
    """0..1 lightning risk from MET Norway fields. A thunder symbol for the coming hour is an active
    thunderstorm (cell-forming); a thunder symbol only in the 6 h outlook is a potential (below the cell threshold)."""
    s = 0.0
    sym = (symbol_1h or "").lower()
    if "thunder" in sym:
        s = 0.95 if "heavy" in sym else 0.85
    elif "thunder" in (symbol_6h or "").lower():
        s = 0.35
    if p_thunder is not None:  # present in some MET products, as a percentage
        s = max(s, min(0.9, float(p_thunder) / 100.0 * 0.9))
    return round(s, 3)


def parse_metno(data: dict) -> dict | None:
    """Reduce a locationforecast/complete response to what the engine needs (the first, i.e. current, hour)."""
    try:
        t0 = data["properties"]["timeseries"][0]
        inst = t0["data"]["instant"]["details"]
    except (KeyError, IndexError, TypeError):
        return None
    n1 = t0["data"].get("next_1_hours", {})
    n6 = t0["data"].get("next_6_hours", {})
    speed_ms = inst.get("wind_speed") or 0.0
    return {
        "time": t0.get("time"),
        "symbol_1h": (n1.get("summary") or {}).get("symbol_code"),
        "symbol_6h": (n6.get("summary") or {}).get("symbol_code"),
        "p_thunder": (n1.get("details") or {}).get("probability_of_thunder"),
        "precip_mm": (n1.get("details") or {}).get("precipitation_amount"),
        "temp_c": inst.get("air_temperature"),
        "humidity": inst.get("relative_humidity"),
        "wind_kmh": round(speed_ms * 3.6, 1),
        "wind_from": inst.get("wind_from_direction") or 0.0,
    }


async def metno_point(client: httpx.AsyncClient, lat: float, lon: float) -> dict | None:
    """One point from MET Norway, cached until the API's own Expires time (it asks clients to do this)."""
    key = (round(lat, 4), round(lon, 4))
    now = datetime.now(timezone.utc)
    hit = _metno_cache.get(key)
    if hit and hit["expires"] > now:
        return hit["obs"]
    headers = {"If-Modified-Since": hit["modified"]} if hit and hit.get("modified") else {}
    r = await client.get(METNO, params={"lat": f"{key[0]:.4f}", "lon": f"{key[1]:.4f}"}, headers=headers)
    if r.status_code == 304 and hit:
        obs = hit["obs"]
    else:
        r.raise_for_status()
        obs = parse_metno(r.json())
        if obs is None:
            return None
    try:
        expires = parsedate_to_datetime(r.headers["Expires"])
    except (KeyError, TypeError, ValueError):
        expires = now  # no usable header: do not cache
    _metno_cache[key] = {"expires": expires, "modified": r.headers.get("Last-Modified") or (hit or {}).get("modified"), "obs": obs}
    return obs


def detect_cells(grid: RiskGrid, wind_u: np.ndarray, wind_v: np.ndarray, threshold: float = 0.5) -> list[Cell]:
    """Connected components (8-neighbour) of grid points above threshold."""
    rows, cols = grid.values.shape
    seen = np.zeros_like(grid.values, dtype=bool)
    cells: list[Cell] = []
    for i in range(rows):
        for j in range(cols):
            if seen[i, j] or grid.values[i, j] < threshold:
                continue
            stack, members = [(i, j)], []
            seen[i, j] = True
            while stack:
                a, b = stack.pop()
                members.append((a, b))
                for da in (-1, 0, 1):
                    for db in (-1, 0, 1):
                        x, y = a + da, b + db
                        if 0 <= x < rows and 0 <= y < cols and not seen[x, y] and grid.values[x, y] >= threshold:
                            seen[x, y] = True
                            stack.append((x, y))
            w = np.array([grid.values[a, b] for a, b in members])
            lat = float(np.average([grid.lats[a] for a, _ in members], weights=w))
            lon = float(np.average([grid.lons[b] for _, b in members], weights=w))
            u = float(np.mean([wind_u[a, b] for a, b in members]))
            v = float(np.mean([wind_v[a, b] for a, b in members]))
            speed = math.hypot(u, v)  # km/h
            heading = (math.degrees(math.atan2(u, v)) + 360) % 360  # direction of travel
            cell_km = grid.step * 111.0
            radius = max(6.0, math.sqrt(len(members)) * cell_km * 0.6)
            cells.append(
                Cell(
                    id=f"LIVE-{len(cells) + 1}",
                    lat=lat,
                    lon=lon,
                    heading=heading,
                    speed_kmh=max(5.0, min(speed, 70.0)),
                    radius_max_km=radius,
                    intensity_max=float(w.max()),
                    lifetime_min=10_000,
                    source="live",
                    observed_radius_km=radius,
                    observed_intensity=float(w.max()),
                )
            )
    return cells


class LiveWeather:
    def __init__(self, bbox: tuple[float, float, float, float], step: float) -> None:
        self.bbox = bbox  # lat_min, lat_max, lon_min, lon_max
        self.grid = RiskGrid(*bbox, step=step)
        self.cells: list[Cell] = []
        self.updated_at: datetime | None = None
        self.last_error: str = ""
        self.points: int = self.grid.values.size
        self.source: str = ""  # "open-meteo" or "met.no": which feed produced the current picture

    async def refresh(self, now: datetime) -> None:
        """Open-Meteo first (it has CAPE and 700 hPa wind); MET Norway if it refuses or is down."""
        try:
            await self._refresh_open_meteo(now)
            self.source = "open-meteo"
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            log.warning("Open-Meteo unavailable (%s); falling back to MET Norway", exc)
            await self._refresh_metno(now)
            self.source = "met.no"

    async def _refresh_metno(self, now: datetime) -> None:
        rows, cols = self.grid.values.shape
        risk = np.zeros((rows, cols))
        wu = np.zeros((rows, cols))
        wv = np.zeros((rows, cols))
        coarse: dict[tuple[int, int], dict | None] = {}
        failed = 0
        async with httpx.AsyncClient(timeout=30, headers=METNO_UA) as client:
            # every second grid point is enough for storm-scale features and halves the load on a free service
            for i in range(0, rows, 2):
                for j in range(0, cols, 2):
                    try:
                        obs = await metno_point(client, float(self.grid.lats[i]), float(self.grid.lons[j]))
                    except httpx.HTTPError:
                        obs, failed = None, failed + 1
                    coarse[(i, j)] = obs
                    await asyncio.sleep(0.05)
        if coarse and failed > len(coarse) / 2:
            raise RuntimeError(f"MET Norway failed for {failed} of {len(coarse)} points")
        for i in range(rows):
            for j in range(cols):
                obs = coarse.get((i - i % 2, j - j % 2))
                if not obs:
                    continue
                risk[i, j] = metno_risk(obs["symbol_1h"], obs["symbol_6h"], obs["p_thunder"])
                spd = min(70.0, obs["wind_kmh"] * METNO_STEERING_FACTOR)
                to = math.radians((obs["wind_from"] + 180) % 360)
                wu[i, j], wv[i, j] = spd * math.sin(to), spd * math.cos(to)
        self.grid.values = risk
        self.cells = detect_cells(self.grid, wu, wv)
        self.updated_at = now
        self.last_error = ""
        log.info("live weather refreshed from MET Norway: %d of %d points, %d cells", len(coarse) - failed, len(coarse), len(self.cells))

    async def _refresh_open_meteo(self, now: datetime) -> None:
        lats, lons = [], []
        for la in self.grid.lats:
            for lo in self.grid.lons:
                lats.append(round(float(la), 3))
                lons.append(round(float(lo), 3))
        codes, capes, precs, wu, wv = [], [], [], [], []
        async with httpx.AsyncClient(timeout=40, headers=UA) as client:
            for k in range(0, len(lats), 100):
                params = {
                    "latitude": ",".join(map(str, lats[k : k + 100])),
                    "longitude": ",".join(map(str, lons[k : k + 100])),
                    "current": "weather_code,cape,precipitation",
                    "hourly": "wind_speed_700hPa,wind_direction_700hPa",
                    "forecast_hours": 1,
                    "wind_speed_unit": "kmh",
                    "timezone": "Asia/Kolkata",
                }
                r = await client.get(OPEN_METEO, params=params)
                r.raise_for_status()
                data = r.json()
                if isinstance(data, dict):
                    data = [data]
                for d in data:
                    cur = d.get("current", {})
                    hr = d.get("hourly", {})
                    codes.append(cur.get("weather_code"))
                    capes.append(cur.get("cape"))
                    precs.append(cur.get("precipitation"))
                    spd = (hr.get("wind_speed_700hPa") or [0])[0] or 0.0
                    frm = (hr.get("wind_direction_700hPa") or [0])[0] or 0.0
                    to = math.radians((frm + 180) % 360)
                    wu.append(spd * math.sin(to))
                    wv.append(spd * math.cos(to))
                await asyncio.sleep(0.2)
        shape = self.grid.values.shape
        self.grid.values = np.array(
            [risk_score(c, cp, p) for c, cp, p in zip(codes, capes, precs)], dtype=float
        ).reshape(shape)
        self.cells = detect_cells(self.grid, np.array(wu).reshape(shape), np.array(wv).reshape(shape))
        self.updated_at = now
        self.last_error = ""
        log.info("live weather refreshed: %d points, %d cells", len(codes), len(self.cells))

    def advect(self, dt_min: float) -> None:
        for c in self.cells:
            c.lat, c.lon = destination(c.lat, c.lon, c.heading, c.speed_kmh * dt_min / 60.0)
            c.age_min += dt_min


async def fetch_conditions(points: list[dict]) -> list[dict]:
    """Current conditions for a few reference towns (dashboard weather strip)."""
    params = {
        "latitude": ",".join(str(p["lat"]) for p in points),
        "longitude": ",".join(str(p["lon"]) for p in points),
        "current": "temperature_2m,relative_humidity_2m,weather_code,cape,wind_speed_10m,wind_direction_10m,precipitation",
        "wind_speed_unit": "kmh",
        "timezone": "Asia/Kolkata",
    }
    try:
        async with httpx.AsyncClient(timeout=20, headers=UA) as client:
            r = await client.get(OPEN_METEO, params=params)
            r.raise_for_status()
            data = r.json()
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("Open-Meteo conditions unavailable (%s); using MET Norway", exc)
        return await _conditions_metno(points)
    if isinstance(data, dict):
        data = [data]
    out = []
    for p, d in zip(points, data):
        cur = d.get("current", {})
        out.append(
            {
                "name": p["name"],
                "name_kn": p.get("name_kn", ""),
                "lat": p["lat"],
                "lon": p["lon"],
                "temp_c": cur.get("temperature_2m"),
                "humidity": cur.get("relative_humidity_2m"),
                "weather_code": cur.get("weather_code"),
                "cape": cur.get("cape"),
                "wind_kmh": cur.get("wind_speed_10m"),
                "wind_dir": cur.get("wind_direction_10m"),
                "precip_mm": cur.get("precipitation"),
                "risk": risk_score(cur.get("weather_code"), cur.get("cape"), cur.get("precipitation")),
                "time": cur.get("time"),
            }
        )
    return out


async def _conditions_metno(points: list[dict]) -> list[dict]:
    """The dashboard weather strip from MET Norway (no CAPE or weather code, so those stay empty)."""
    out = []
    async with httpx.AsyncClient(timeout=20, headers=METNO_UA) as client:
        for p in points:
            obs = await metno_point(client, p["lat"], p["lon"])
            if not obs:
                continue
            out.append(
                {
                    "name": p["name"],
                    "name_kn": p.get("name_kn", ""),
                    "lat": p["lat"],
                    "lon": p["lon"],
                    "temp_c": obs["temp_c"],
                    "humidity": obs["humidity"],
                    "weather_code": None,
                    "cape": None,
                    "wind_kmh": obs["wind_kmh"],
                    "wind_dir": obs["wind_from"],
                    "precip_mm": obs["precip_mm"],
                    "risk": metno_risk(obs["symbol_1h"], obs["symbol_6h"], obs["p_thunder"]),
                    "time": obs["time"],
                }
            )
            await asyncio.sleep(0.05)
    return out
