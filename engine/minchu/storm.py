"""Storm model: a simulation clock, thunderstorm cells, lightning strikes and
the risk field the dashboard draws as a heat layer."""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import numpy as np

from .geo import destination, haversine_km

IST = timezone(timedelta(hours=5, minutes=30))


class SimClock:
    """Simulation time that runs `speed` times faster than wall-clock time.
    Changing speed keeps time continuous. In live mode speed is 1 and the
    clock is anchored to real time."""

    def __init__(self, speed: float = 1.0, start: datetime | None = None) -> None:
        self._speed = speed
        self._anchor_real = time.monotonic()
        self._anchor_sim = start or datetime.now(IST).replace(tzinfo=None)

    @property
    def speed(self) -> float:
        return self._speed

    def now(self) -> datetime:
        return self._anchor_sim + timedelta(seconds=(time.monotonic() - self._anchor_real) * self._speed)

    def set_speed(self, speed: float) -> None:
        now = self.now()
        self._anchor_real, self._anchor_sim, self._speed = time.monotonic(), now, max(0.0, speed)

    def reset(self, start: datetime | None = None, speed: float | None = None) -> None:
        self._anchor_real = time.monotonic()
        self._anchor_sim = start or datetime.now(IST).replace(tzinfo=None)
        if speed is not None:
            self._speed = speed


@dataclass
class Cell:
    """One thunderstorm cell. heading is the direction it moves TOWARD."""

    id: str
    lat: float
    lon: float
    heading: float
    speed_kmh: float
    radius_max_km: float
    intensity_max: float
    lifetime_min: float
    age_min: float = 0.0
    flash_rate_max: float = 7.0  # cloud-to-ground strikes per minute at peak
    source: str = "sim"
    track: list[tuple[float, float]] = field(default_factory=list)
    # live cells carry a fixed observed radius/intensity instead of a lifecycle
    observed_radius_km: float | None = None
    observed_intensity: float | None = None

    def _phase(self, age: float) -> float:
        """0..1 lifecycle envelope: grow (first 25%), mature, decay (last 30%)."""
        if self.lifetime_min <= 0:
            return 0.0
        f = age / self.lifetime_min
        if f <= 0 or f >= 1:
            return 0.0
        if f < 0.25:
            return math.sin(f / 0.25 * math.pi / 2)
        if f > 0.7:
            return math.cos((f - 0.7) / 0.3 * math.pi / 2)
        return 1.0

    def intensity_at(self, age: float | None = None) -> float:
        if self.observed_intensity is not None:
            return self.observed_intensity
        return self.intensity_max * self._phase(self.age_min if age is None else age)

    def radius_at(self, age: float | None = None) -> float:
        if self.observed_radius_km is not None:
            return self.observed_radius_km
        p = self._phase(self.age_min if age is None else age)
        return self.radius_max_km * (0.35 + 0.65 * p) if p > 0 else 0.0

    @property
    def intensity(self) -> float:
        return self.intensity_at()

    @property
    def radius_km(self) -> float:
        return self.radius_at()

    @property
    def alive(self) -> bool:
        if self.observed_intensity is not None:
            return self.observed_intensity > 0
        return 0 <= self.age_min < self.lifetime_min

    def position_at(self, minutes_ahead: float) -> tuple[float, float]:
        return destination(self.lat, self.lon, self.heading, self.speed_kmh * minutes_ahead / 60.0)

    def advance(self, dt_min: float) -> None:
        self.lat, self.lon = self.position_at(dt_min)
        self.age_min += dt_min
        if not self.track or haversine_km(self.track[-1][0], self.track[-1][1], self.lat, self.lon) > 1.5:
            self.track.append((round(self.lat, 4), round(self.lon, 4)))
            self.track = self.track[-40:]

    def forecast(self, minutes: list[float]) -> list[tuple[float, float, float]]:
        out = []
        for m in minutes:
            lat, lon = self.position_at(m)
            r = self.radius_at(self.age_min + m) if self.observed_radius_km is None else self.observed_radius_km
            out.append((round(lat, 4), round(lon, 4), round(r, 2)))
        return out

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "lat": round(self.lat, 4),
            "lon": round(self.lon, 4),
            "radius_km": round(self.radius_km, 2),
            "intensity": round(self.intensity, 3),
            "heading": round(self.heading, 1),
            "speed_kmh": round(self.speed_kmh, 1),
            "age_min": round(self.age_min, 1),
            "source": self.source,
            "track": self.track[-25:],
            "forecast": self.forecast([10, 20, 30, 45, 60]),
        }


@dataclass
class Strike:
    id: int
    ts: datetime
    lat: float
    lon: float
    cell_id: str
    peak_ka: float
    polarity: str  # "-" or "+"

    def to_dict(self, now: datetime) -> dict:
        return {
            "id": self.id,
            "lat": round(self.lat, 4),
            "lon": round(self.lon, 4),
            "age_s": round((now - self.ts).total_seconds(), 1),
            "ka": round(self.peak_ka, 1),
            "pol": self.polarity,
            "cell": self.cell_id,
        }


def spawn_strikes(
    cell: Cell, dt_min: float, now: datetime, rng: random.Random, next_id: int
) -> list[Strike]:
    """Poisson cloud-to-ground strikes inside a cell, biased to its leading edge."""
    rate = cell.flash_rate_max * cell.intensity
    if rate <= 0 or dt_min <= 0:
        return []
    lam = rate * dt_min
    # Knuth Poisson sampler (lam is small per tick)
    n, p, l_ = 0, 1.0, math.exp(-lam)
    while True:
        p *= rng.random()
        if p <= l_:
            break
        n += 1
    out = []
    r = max(cell.radius_km, 1.0)
    for i in range(n):
        dist = abs(rng.gauss(0, r * 0.55))
        # leading-edge bias: angle spread around heading
        ang = cell.heading + rng.gauss(0, 75) if rng.random() < 0.6 else rng.uniform(0, 360)
        lat, lon = destination(cell.lat, cell.lon, ang, min(dist, r * 1.3))
        positive = rng.random() < 0.1
        ka = abs(rng.lognormvariate(3.2, 0.5)) * (1.6 if positive else 1.0)
        # spread timestamps within the tick so the animation does not pulse
        ts = now - timedelta(minutes=dt_min * rng.random())
        out.append(Strike(next_id + i, ts, lat, lon, cell.id, ka, "+" if positive else "-"))
    return out


class RiskGrid:
    """Regular lat/lon grid over the pilot region holding a 0..1 risk value."""

    def __init__(self, lat_min: float, lat_max: float, lon_min: float, lon_max: float, step: float) -> None:
        self.lat_min, self.lat_max = lat_min, lat_max
        self.lon_min, self.lon_max = lon_min, lon_max
        self.step = step
        self.lats = np.arange(lat_min, lat_max + 1e-9, step)
        self.lons = np.arange(lon_min, lon_max + 1e-9, step)
        self.values = np.zeros((len(self.lats), len(self.lons)), dtype=float)
        self._lat2d, self._lon2d = np.meshgrid(self.lats, self.lons, indexing="ij")

    def from_cells(self, cells: list[Cell]) -> None:
        """Synthetic risk field: Gaussian bumps around each cell plus a forward
        'threat cone' along its track (used in simulation mode)."""
        v = np.zeros_like(self.values)
        km_lat = 111.0
        for c in cells:
            if not c.alive or c.intensity <= 0:
                continue
            km_lon = 111.0 * math.cos(math.radians(c.lat))
            for minutes, weight in ((0, 1.0), (20, 0.55), (40, 0.3)):
                lat, lon = c.position_at(minutes)
                r = max(c.radius_km, 2.0) * (1.0 + minutes / 60)
                d2 = ((self._lat2d - lat) * km_lat) ** 2 + ((self._lon2d - lon) * km_lon) ** 2
                v = np.maximum(v, c.intensity * weight * np.exp(-d2 / (2 * (r * 1.1) ** 2)))
        self.values = np.clip(v, 0, 1)

    def payload(self) -> dict:
        return {
            "lat_min": round(float(self.lats[0]), 4),
            "lon_min": round(float(self.lons[0]), 4),
            "step": self.step,
            "rows": len(self.lats),
            "cols": len(self.lons),
            "values": (self.values * 100).round().astype(int).flatten().tolist(),
        }
