"""Live mode: thunderstorm detection from Open-Meteo (free, no API key).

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
from datetime import datetime

import httpx
import numpy as np

from .geo import destination
from .storm import Cell, RiskGrid

log = logging.getLogger("minchu.weather")

OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
UA = {"User-Agent": "minchu/1.0 (lightning early warning)"}
THUNDER_CODES = {95: 0.85, 96: 0.95, 99: 1.0}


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

    async def refresh(self, now: datetime) -> None:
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
    async with httpx.AsyncClient(timeout=20, headers=UA) as client:
        r = await client.get(OPEN_METEO, params=params)
        r.raise_for_status()
        data = r.json()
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
