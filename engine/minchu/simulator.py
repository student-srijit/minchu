"""Storm scenarios for demos and drills.

The three hand-written scenarios are modelled on typical pre-monsoon / monsoon
thunderstorm behaviour over north Karnataka (squall lines moving north-east,
long-lived single cells, scattered afternoon 'popcorn' storms). They are
simulations. replay.py adds scenarios rebuilt from real past storm days in the
project's own dataset (model-derived, not observed strikes); they are registered
into SCENARIOS below.
"""

from __future__ import annotations

import logging
import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .storm import Cell, Strike, spawn_strikes

log = logging.getLogger("minchu.simulator")


@dataclass(frozen=True)
class CellSpec:
    start_min: float
    lat: float
    lon: float
    heading: float
    speed_kmh: float
    radius_km: float
    intensity: float
    lifetime_min: float
    flash_rate: float = 7.0


@dataclass(frozen=True)
class Scenario:
    id: str
    name: str
    name_kn: str
    description: str
    focus: tuple[float, float, float]  # lat, lon, zoom
    demo_point: tuple[float, float]  # where the demo villager lives (on the storm path)
    cells: tuple[CellSpec, ...]
    # extra, JSON-friendly facts shown to the dashboard (replays: date, taluks, peak hour, real_data...)
    meta: dict = field(default_factory=dict, compare=False)

    @property
    def duration_min(self) -> float:
        return max(c.start_min + c.lifetime_min for c in self.cells)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "name_kn": self.name_kn,
            "description": self.description,
            "focus": list(self.focus),
            "duration_min": round(self.duration_min),
            "cells": len(self.cells),
            "kind": "simulation",
            "real_data": False,
            **self.meta,
        }


SCENARIOS: dict[str, Scenario] = {
    s.id: s
    for s in (
        Scenario(
            id="raichur_squall",
            name="Squall line over Sindhanur–Manvi–Raichur",
            name_kn="ಸಿಂಧನೂರು–ಮಾನ್ವಿ–ರಾಯಚೂರು ಗುಡುಗು ಸಹಿತ ಬಿರುಗಾಳಿ",
            description=(
                "Three cells form south-west of Sindhanur in the afternoon and race north-east "
                "at 35-40 km/h across paddy and cotton fields towards Manvi and Raichur. The "
                "classic pattern behind most lightning deaths: farmers are mid-field when it hits."
            ),
            focus=(15.9, 76.85, 9),
            demo_point=(15.866, 76.814),  # Jawalagera, Sindhanur taluk (Govt Hospital 350 m)
            cells=(
                CellSpec(0, 15.59, 76.46, 51, 38, 11, 0.95, 150, 8.0),
                CellSpec(10, 15.83, 76.43, 56, 34, 9, 0.8, 130, 6.5),
                CellSpec(25, 15.52, 76.86, 44, 40, 8, 0.75, 115, 6.0),
            ),
        ),
        Scenario(
            id="yadgir_supercell",
            name="Long-lived storm: Shorapur → Shahapur → Yadgir",
            name_kn="ಸುರಪುರ → ಶಹಾಪುರ → ಯಾದಗಿರಿ ಬಲವಾದ ಚಂಡಮಾರುತ",
            description=(
                "A single intense, long-lived thunderstorm tracks north-east across Yadgir "
                "district for three hours with very high strike rates."
            ),
            focus=(16.62, 76.9, 9),
            demo_point=(16.561, 76.868),  # Savura, Shahapur taluk (Govt primary school 60 m)
            cells=(CellSpec(0, 16.36, 76.55, 48, 30, 14, 1.0, 185, 12.0),),
        ),
        Scenario(
            id="koppal_popcorn",
            name="Scattered afternoon storms, Koppal district",
            name_kn="ಕೊಪ್ಪಳ ಜಿಲ್ಲೆಯಲ್ಲಿ ಚದುರಿದ ಮಧ್ಯಾಹ್ನದ ಗುಡುಗು ಮಳೆ",
            description=(
                "Five short-lived cells pop up one after another around Kushtagi, Koppal, "
                "Gangavathi and Yelburga - the hardest case, because storms appear with little "
                "warning."
            ),
            focus=(15.5, 76.3, 9),
            demo_point=(15.539, 76.326),  # Musalapura, Kanakagiri taluk (PHC 250 m)
            cells=(
                CellSpec(0, 15.50, 76.05, 85, 16, 7, 0.8, 95, 6.0),
                CellSpec(8, 15.70, 76.10, 100, 14, 6, 0.65, 60, 5.0),
                CellSpec(18, 15.36, 76.40, 75, 18, 8, 0.85, 75, 7.0),
                CellSpec(30, 15.58, 75.98, 95, 15, 6, 0.7, 65, 5.5),
                CellSpec(42, 15.48, 76.55, 70, 20, 7, 0.8, 70, 6.5),
            ),
        ),
    )
}


class Simulator:
    """Runs a scenario against the sim clock and produces cells + strikes."""

    def __init__(self, seed: int = 7) -> None:
        self.rng = random.Random(seed)
        self.scenario: Scenario | None = None
        self.t0: datetime | None = None
        self.last: datetime | None = None
        self.cells: list[Cell] = []
        self.strikes: list[Strike] = []
        self._spawned: set[int] = set()
        self._next_strike = 1
        self.total_strikes = 0

    @property
    def running(self) -> bool:
        return self.scenario is not None

    def elapsed_min(self, now: datetime) -> float:
        return 0.0 if self.t0 is None else (now - self.t0).total_seconds() / 60.0

    def start(self, scenario_id: str, now: datetime, seed: int | None = None) -> Scenario:
        if scenario_id not in SCENARIOS:
            raise KeyError(scenario_id)
        self.rng = random.Random(seed if seed is not None else 7)
        self.scenario = SCENARIOS[scenario_id]
        self.t0 = self.last = now
        self.cells, self.strikes, self._spawned = [], [], set()
        self._next_strike, self.total_strikes = 1, 0
        return self.scenario

    def stop(self) -> None:
        self.scenario = None
        self.cells = []

    def clear(self) -> None:
        self.stop()
        self.strikes = []
        self.t0 = self.last = None

    def step(self, now: datetime) -> list[Strike]:
        """Advance to `now`; returns strikes created in this step."""
        if not self.scenario or self.last is None or self.t0 is None:
            return []
        dt_min = max(0.0, (now - self.last).total_seconds() / 60.0)
        self.last = now
        elapsed = self.elapsed_min(now)
        for idx, spec in enumerate(self.scenario.cells):
            if idx not in self._spawned and elapsed >= spec.start_min:
                self._spawned.add(idx)
                cell = Cell(
                    id=f"{self.scenario.id[:3].upper()}-{idx + 1}",
                    lat=spec.lat,
                    lon=spec.lon,
                    heading=spec.heading,
                    speed_kmh=spec.speed_kmh,
                    radius_max_km=spec.radius_km,
                    intensity_max=spec.intensity,
                    lifetime_min=spec.lifetime_min,
                    flash_rate_max=spec.flash_rate,
                )
                # catch up if we spawned late (large tick / high speed)
                late = elapsed - spec.start_min
                if late > 0:
                    cell.advance(late)
                self.cells.append(cell)
        new: list[Strike] = []
        # integrate in <=1 sim-minute slices so fast-forward stays smooth
        remaining = dt_min
        while remaining > 1e-9:
            slice_min = min(1.0, remaining)
            remaining -= slice_min
            for c in self.cells:
                if not c.alive:
                    continue
                c.advance(slice_min)
                if c.alive:
                    batch = spawn_strikes(c, slice_min, now - timedelta(minutes=remaining), self.rng, self._next_strike)
                    self._next_strike += len(batch)
                    new.extend(batch)
        self.cells = [c for c in self.cells if c.alive]
        self.strikes.extend(new)
        self.total_strikes += len(new)
        cutoff = now - timedelta(minutes=45)
        self.strikes = [s for s in self.strikes if s.ts >= cutoff]
        return new

    def finished(self, now: datetime, all_clear_min: float) -> bool:
        if not self.scenario:
            return False
        all_spawned = len(self._spawned) == len(self.scenario.cells)
        return all_spawned and not self.cells and self.elapsed_min(now) > self.scenario.duration_min + all_clear_min + 2


def _register_replays() -> None:
    """Add the real-storm replays to SCENARIOS. Optional: a missing or broken data file never stops the engine."""
    try:
        from .replay import register

        register(SCENARIOS)
    except Exception as exc:  # noqa: BLE001
        log.warning("storm replays not available (%r)", exc)


_register_replays()
