"""Nowcast: for every village, how many minutes until lightning can reach it.

A village is 'reached' when it is inside a storm cell's projected radius plus a
strike buffer (lightning regularly strikes 8-15 km from the storm core - the
'bolt from the blue'). Projection uses each cell's current motion vector.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np

from .geo import haversine_km_vec
from .storm import Cell, Strike

LEVELS = ["clear", "watch", "warning", "danger"]
LEVEL_RANK = {name: i for i, name in enumerate(LEVELS)}


@dataclass
class VillageThreat:
    level: str
    eta_min: float | None
    cell_id: str
    distance_km: float | None  # from village to nearest cell edge (0 = inside)
    nearest_strike_km: float | None


class Nowcaster:
    def __init__(self, village_ids: list[int], lats: list[float], lons: list[float]) -> None:
        self.ids = np.array(village_ids)
        self.lat = np.array(lats, dtype=float)
        self.lon = np.array(lons, dtype=float)
        self.index = {vid: i for i, vid in enumerate(village_ids)}

    def evaluate(
        self,
        cells: list[Cell],
        strikes: list[Strike],
        now: datetime,
        *,
        buffer_km: float,
        warning_min: float,
        watch_min: float,
        danger_strike_km: float,
        horizon_min: int = 75,
        step_min: int = 1,
    ) -> dict[int, VillageThreat]:
        """Returns threats only for villages that are not 'clear'."""
        n = len(self.ids)
        best_eta = np.full(n, np.inf)
        best_cell = np.full(n, "", dtype=object)
        edge_dist = np.full(n, np.inf)
        steps = np.arange(0, horizon_min + 1, step_min)

        for c in cells:
            if not c.alive or c.intensity < 0.15:
                continue
            # cheap prefilter: villages that could be reached within the horizon
            reach = c.speed_kmh * horizon_min / 60.0 + c.radius_km + buffer_km + 5
            d0 = haversine_km_vec(self.lat, self.lon, c.lat, c.lon)
            cand = np.where(d0 <= reach)[0]
            if cand.size == 0:
                continue
            edge_now = d0[cand] - (c.radius_km + buffer_km)
            edge_dist[cand] = np.minimum(edge_dist[cand], np.maximum(edge_now, 0))
            eta = np.full(cand.size, np.inf)
            for m in steps:
                lat, lon = c.position_at(float(m))
                r = (c.radius_at(c.age_min + m) if c.observed_radius_km is None else c.observed_radius_km) + buffer_km
                if r <= buffer_km:  # cell dissipated by then
                    break
                d = haversine_km_vec(self.lat[cand], self.lon[cand], lat, lon)
                hit = (d <= r) & np.isinf(eta)
                eta[hit] = m
                if not np.isinf(eta).any():
                    break
            better = eta < best_eta[cand]
            idx = cand[better]
            best_eta[idx] = eta[better]
            best_cell[idx] = c.id

        # recent strikes near a village => danger, regardless of the projection
        near_strike = np.full(n, np.inf)
        recent = [s for s in strikes if now - s.ts <= timedelta(minutes=10)]
        for s in recent:
            d = haversine_km_vec(self.lat, self.lon, s.lat, s.lon)
            near_strike = np.minimum(near_strike, d)

        out: dict[int, VillageThreat] = {}
        for i in np.where(np.isfinite(best_eta) | (near_strike <= danger_strike_km))[0]:
            eta = best_eta[i]
            ns = near_strike[i]
            if ns <= danger_strike_km or eta <= 0:
                level = "danger"
            elif eta <= warning_min:
                level = "warning"
            elif eta <= watch_min:
                level = "watch"
            else:
                continue
            out[int(self.ids[i])] = VillageThreat(
                level=level,
                eta_min=None if not np.isfinite(eta) else float(eta),
                cell_id=str(best_cell[i]),
                distance_km=None if not np.isfinite(edge_dist[i]) else round(float(edge_dist[i]), 1),
                nearest_strike_km=None if not np.isfinite(ns) else round(float(ns), 1),
            )
        return out

    def nearest_strike_km(self, village_id: int, strikes: list[Strike], since: datetime) -> float | None:
        i = self.index.get(village_id)
        recent = [s for s in strikes if s.ts >= since]
        if i is None or not recent:
            return None
        lat = np.array([s.lat for s in recent])
        lon = np.array([s.lon for s in recent])
        return float(haversine_km_vec(lat, lon, float(self.lat[i]), float(self.lon[i])).min())
