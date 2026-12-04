"""Real storm replay: drill scenarios rebuilt from actual past storm days.

The project's own dataset (data/storm-history, built by scripts/build_storm_history.py and shipped here in compact
form as data/storm_replay.json) records, hour by hour, which taluks the weather model put under a thunderstorm. This
module turns the strongest of those days into simulator scenarios, so the operator can run a drill that is
"what Minchu would have done on 26 July 2026" instead of only a hand-written storm.

What a replay is, honestly: a reconstruction from MODEL-DERIVED thunderstorm indicators (Open-Meteo), not observed
lightning strikes and not radar. Cell positions are the taluk centres the model reported; movement between hours is
inferred from the taluks that light up in consecutive hours; the strength comes from CAPE, the size from rainfall and
gusts. Replays are ordinary scenarios: they only run in drill (sim) mode, carry the DRILL label on every message
to a real person, need no network, and never start by themselves.

Rules used to build a day (all deterministic, so the same data always gives the same scenario):
  * only the strongest WINDOW_HOURS-hour window of the day is replayed, and quiet gaps are squeezed to at most
    MAX_GAP_HOURS, so a drill never waits half a day for the next burst;
  * a taluk with thunder in consecutive hours is one cell; thunder in the NEXT hour in a nearby taluk (within
    MAX_LINK_KM, nearest first, one-to-one) continues the same cell, which then moves from the first taluk centre to
    the last at the speed the data implies (stationary when it did not change taluk);
  * intensity 0.55..1.0 from CAPE (3,500 J/kg and above is full strength), radius 6..15 km from rainfall and gusts,
    flash rate 4..12 per minute from CAPE.
"""

from __future__ import annotations

import json
import logging
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from .geo import bearing_deg, destination, haversine_km

log = logging.getLogger("minchu.replay")

DATA_FILE = Path(__file__).parent / "data" / "storm_replay.json"

WINDOW_HOURS = 5  # replay the strongest N-hour window of the day
MAX_GAP_HOURS = 2  # quiet gaps inside the window are squeezed to this
PAD_MIN = 10  # a cell exists this long before its first thunder hour and after its last
MAX_LINK_KM = 55.0  # next-hour thunder this close to a cell's taluk continues the same cell (about 55 km/h)
TOP_WIDESPREAD = 8  # widespread days to ship
WIDESPREAD_TALUKS = 3  # same definition as data/storm-history/regional_days.csv
MIN_MOVE_KM = 3.0  # a track that ends this close to where it began is treated as stationary
MAX_SPEED_KMH = 55.0
CAPE_FULL = 3500.0  # J/kg at which a replayed cell is at full strength

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
MONTHS_KN = ("ಜನವರಿ", "ಫೆಬ್ರವರಿ", "ಮಾರ್ಚ್", "ಏಪ್ರಿಲ್", "ಮೇ", "ಜೂನ್", "ಜುಲೈ", "ಆಗಸ್ಟ್", "ಸೆಪ್ಟೆಂಬರ್", "ಅಕ್ಟೋಬರ್", "ನವೆಂಬರ್", "ಡಿಸೆಂಬರ್")
NOTE = "Model-derived from Open-Meteo, not observed lightning strikes."

# a row of the data: [hour_ist, taluk_id, cape_jkg, precip_mm, gust_kmh]
Row = list


def load(path: Path = DATA_FILE) -> dict | None:
    """The shipped replay data, or None when it is missing or unreadable (replays are optional)."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        log.warning("replay data not loaded from %s (%r)", path, exc)
        return None
    if not isinstance(data.get("days"), dict) or not isinstance(data.get("taluks"), dict):
        log.warning("replay data in %s has an unexpected shape", path)
        return None
    return data


def pick_days(days: dict[str, list[Row]], top_widespread: int = TOP_WIDESPREAD) -> list[str]:
    """The strongest widespread days (most taluks, then most taluk-hours, then highest CAPE) plus the strongest
    day with thunder in a single taluk. Ties break on the date, so the choice is stable."""
    stats = {d: (len({r[1] for r in rows}), len(rows), max(r[2] for r in rows)) for d, rows in days.items() if rows}
    wide = sorted((d for d, (t, _, _) in stats.items() if t >= WIDESPREAD_TALUKS), key=lambda d: (-stats[d][0], -stats[d][1], -stats[d][2], d))[:top_widespread]
    single = sorted((d for d, (t, _, _) in stats.items() if t == 1), key=lambda d: (-stats[d][1], -stats[d][2], d))
    return wide + single[:1]


def _window(rows: list[Row]) -> list[Row]:
    """The WINDOW_HOURS-hour stretch of the day with the most taluk-hours (earliest wins a tie)."""
    per_hour = Counter(r[0] for r in rows)
    best_n, best_start = -1, 0
    for start in sorted(per_hour):
        n = sum(c for h, c in per_hour.items() if start <= h < start + WINDOW_HOURS)
        if n > best_n:
            best_n, best_start = n, start
    return [r for r in rows if best_start <= r[0] < best_start + WINDOW_HOURS]


def _tracks(rows: list[Row], taluks: dict[str, dict]) -> list[list[Row]]:
    """Group thunder hours into cell tracks: same or a nearby taluk in the next hour continues a track."""
    by_hour: dict[int, list[Row]] = defaultdict(list)
    for r in rows:
        by_hour[r[0]].append(r)
    tracks: list[list[Row]] = []
    for hour in sorted(by_hour):
        recs = sorted(by_hour[hour], key=lambda r: r[1])
        open_tracks = [t for t in tracks if t[-1][0] == hour - 1]
        pairs = []
        for ti, t in enumerate(open_tracks):
            a = taluks[t[-1][1]]
            for ri, r in enumerate(recs):
                b = taluks[r[1]]
                d = haversine_km(a["lat"], a["lon"], b["lat"], b["lon"])
                if d <= MAX_LINK_KM:
                    pairs.append((d, t[-1][1], r[1], ti, ri))
        pairs.sort()
        used_t: set[int] = set()
        used_r: set[int] = set()
        for _d, _ta, _tr, ti, ri in pairs:
            if ti in used_t or ri in used_r:
                continue
            used_t.add(ti)
            used_r.add(ri)
            open_tracks[ti].append(recs[ri])
        tracks.extend([r] for ri, r in enumerate(recs) if ri not in used_r)
    return tracks


def _spec(track: list[Row], taluks: dict[str, dict], start_min: float):
    from .simulator import CellSpec

    k = len(track)
    first, last = taluks[track[0][1]], taluks[track[-1][1]]
    dist = haversine_km(first["lat"], first["lon"], last["lat"], last["lon"])
    if k >= 2 and dist >= MIN_MOVE_KM:
        heading = bearing_deg(first["lat"], first["lon"], last["lat"], last["lon"]) % 360
        speed = min(MAX_SPEED_KMH, dist / (k - 1))  # consecutive records are one hour apart
    else:
        heading, speed = 0.0, 0.0  # same taluk all along (or unknown): stationary
    lat, lon = first["lat"], first["lon"]
    if speed > 0:  # start upwind, so the cell is over the first taluk centre in the middle of its first hour
        lat, lon = destination(lat, lon, (heading + 180.0) % 360, speed * (PAD_MIN + 30) / 60.0)
    cape = min(max(r[2] for r in track), CAPE_FULL)
    precip, gust = max(r[3] for r in track), max(r[4] for r in track)
    return CellSpec(
        start_min=float(start_min),
        lat=round(lat, 4),
        lon=round(lon, 4),
        heading=round(heading),
        speed_kmh=round(speed, 1),
        radius_km=round(min(15.0, max(6.0, 6.0 + 0.8 * precip + 0.15 * max(0.0, gust - 20.0))), 1),
        intensity=round(0.55 + 0.45 * cape / CAPE_FULL, 2),
        lifetime_min=float(k * 60 + 2 * PAD_MIN),
        flash_rate=round(4.0 + 8.0 * cape / CAPE_FULL, 1),
    )


def _date_text(date: str) -> tuple[str, str]:
    y, m, d = (int(x) for x in date.split("-"))
    return f"{d} {MONTHS[m - 1]} {y}", f"{d} {MONTHS_KN[m - 1]} {y}"


def scenario_for_day(date: str, rows: list[Row], taluks: dict[str, dict], source: str = ""):
    """One drill scenario from one day's thunder hours (the strongest WINDOW_HOURS-hour window of it)."""
    from .simulator import Scenario

    win = _window(rows)
    hours = sorted({r[0] for r in win})
    offset = {hours[0]: 0.0}
    for prev, h in zip(hours, hours[1:]):
        offset[h] = offset[prev] + min(h - prev, MAX_GAP_HOURS)  # squeeze quiet gaps

    tracks = _tracks(win, taluks)
    specs = sorted((_spec(t, taluks, offset[t[0][0]] * 60.0) for t in tracks), key=lambda c: (c.start_min, c.lat, c.lon))

    per_taluk = Counter(r[1] for r in win)
    order = sorted(per_taluk, key=lambda tid: (-per_taluk[tid], taluks[tid]["name"]))
    names = [taluks[tid]["name"] for tid in order]
    per_hour = Counter(r[0] for r in win)
    cape_hour: dict[int, float] = defaultdict(float)
    for r in win:
        cape_hour[r[0]] += r[2]
    peak = min(per_hour, key=lambda h: (-per_hour[h], -cape_hour[h], h))
    first_h, last_h = hours[0], hours[-1]
    n = len(names)
    date_en, date_kn = _date_text(date)
    shown = ", ".join(names[:4]) + (f" and {n - 4} more" if n > 4 else "")
    centre = taluks[order[0]]
    return Scenario(
        id=f"replay_{date}",
        name=f"Real storm replay: {date_en} ({n} taluk{'s' if n != 1 else ''}, peak {peak:02d}:00)",
        name_kn=f"ನಿಜವಾದ ಚಂಡಮಾರುತ ಮರುಪ್ರಸಾರ: {date_kn} ({n} ತಾಲೂಕು, ಗರಿಷ್ಠ {peak:02d}:00)",
        description=(
            f"Replays {date_en} as the weather model reported it: thunder over {shown} between {first_h:02d}:00 and "
            f"{(last_h + 1) % 24:02d}:00 IST (peak {peak:02d}:00). Each cell appears over its taluk and moves from hour to "
            f"hour as the data implies; the clock is compressed by the drill speed. {NOTE}"
        ),
        focus=(round(sum(taluks[t]["lat"] for t in order) / n, 3), round(sum(taluks[t]["lon"] for t in order) / n, 3), 9),
        demo_point=(centre["lat"], centre["lon"]),
        cells=tuple(specs),
        meta={
            "kind": "replay",
            "date": date,
            "taluks": names,
            "peak_hour": f"{peak:02d}:00",
            "window": f"{first_h:02d}:00-{(last_h + 1) % 24:02d}:00 IST",
            "real_data": True,
            "source": source or "Open-Meteo Historical Forecast API (CC BY 4.0)",
            "note": NOTE,
        },
    )


def build_scenarios(data: dict[str, Any], top_widespread: int = TOP_WIDESPREAD) -> list:
    """The replay scenarios for `data` (the shipped storm_replay.json): top widespread days plus the strongest single-taluk day."""
    days = {d: rows for d, rows in data["days"].items() if rows}
    return [scenario_for_day(d, days[d], data["taluks"], data.get("source", "")) for d in pick_days(days, top_widespread)]


def register(target: dict) -> list[str]:
    """Add the replay scenarios to `target` (simulator.SCENARIOS). Never replaces a scenario that is already there."""
    data = load()
    if data is None:
        return []
    ids = []
    for sc in build_scenarios(data):
        if sc.id not in target:
            target[sc.id] = sc
            ids.append(sc.id)
    log.info("registered %d real-storm replays", len(ids))
    return ids
