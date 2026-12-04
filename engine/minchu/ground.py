"""Citizen ground truth: what people on the ground report, turned into a public layer and a verification signal.

A signed-in person taps "I saw lightning" in the app (a field report of kind `strike`). Those reports are the only
observation of real lightning the system has apart from the weather model, so they matter twice:

* a public map layer (`GET /api/ground`): where people say lightning, damage and injuries are, with nothing that
  identifies a person (no person id, no note text, no phone number);
* a verification signal: several people reporting lightning close together in a short time, near a storm cell the
  engine is tracking, means "the model and the field agree" ("confirmed by N people near the predicted storm").

Because reports reach a public map, abuse is limited three ways: a person's reports count once per 10 minutes for the
map and the clusters, a person can file at most 6 reports an hour (`allow_report`), and a report whose GPS position is
more than 30 km from the person's own village is ignored (`out_of_area`). Nothing here changes how alerts are sent.
"""

from __future__ import annotations

import math
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select

from .db import FieldReport, session_scope
from .geo import haversine_km

PUBLIC_KINDS = ("strike", "damage", "injury")
CLUSTER_KM = 10.0  # strike reports closer than this (to the cluster centre) belong together ...
CLUSTER_MIN = 30.0  # ... if the cluster's latest report is at most this many minutes older
MATCH_KM = 25.0  # a cluster "matches" a storm cell when its centre is within this distance of a tracked cell
DEDUP_MIN = 10.0  # one person's strike reports count at most once per this many minutes
AREA_KM = 30.0  # a GPS fix further than this from the reporter's own village is ignored
REPORTS_PER_HOUR = 6  # per person, all kinds
CONFIRM_PEOPLE = 2  # distinct people needed before a cluster counts as confirmed
MAX_ROWS = 2000
CACHE_SECONDS = 5.0  # the endpoint is public and the database may be remote: serve repeat calls from memory
ANNOUNCE_EVERY_S = 30.0  # maybe_announce does real work at most this often, however often it is called

_IST = timezone(timedelta(hours=5, minutes=30))
_cache: dict[int, tuple[float, dict]] = {}
_announced: dict[tuple, tuple[int, float]] = {}  # cluster key -> (people announced, wall time)
_last_announce_run = 0.0


def _now() -> datetime:
    """Naive IST, the same convention as the engine's clock (reports are stamped with core.clock.now())."""
    return datetime.now(_IST).replace(tzinfo=None)


# ----------------------------------------------------------------------------------------------- validation
def _valid_pair(lat: Any, lon: Any) -> bool:
    try:
        la, lo = float(lat), float(lon)
    except (TypeError, ValueError):
        return False
    return math.isfinite(la) and math.isfinite(lo) and -90 <= la <= 90 and -180 <= lo <= 180


def out_of_area(village: dict | None, lat: Any, lon: Any) -> bool:
    """True when a report must be ignored because of where it claims to be.

    Only judged when both lat and lon are present: a GPS fix more than 30 km from the reporter's own village, or one that
    is not a real coordinate at all. A report with no GPS (or only one half of it) falls back to the village and is fine.
    `village` is the reporter's village record (name, lat, lon), or None when unknown (then nothing can be judged)."""
    if lat is None or lon is None:
        return False
    if not _valid_pair(lat, lon):
        return True
    if not village:
        return False
    return haversine_km(float(lat), float(lon), village["lat"], village["lon"]) > AREA_KM


def allow_report(person_id: int | None, now: datetime | None = None) -> None:
    """Raise HTTP 429 when `person_id` already filed REPORTS_PER_HOUR reports in the last hour. Call it BEFORE the
    report is stored. Counts what is in the database, so it survives restarts. The operator (no person) is not limited."""
    if person_id is None:
        return
    now = now or _now()
    cutoff = now - timedelta(hours=1)
    with session_scope() as s:
        stamps = list(
            s.scalars(
                select(FieldReport.ts).where(FieldReport.person_id == person_id, FieldReport.ts >= cutoff).order_by(FieldReport.ts).limit(REPORTS_PER_HOUR)
            )
        )
    if len(stamps) >= REPORTS_PER_HOUR:
        wait = max(1, math.ceil((stamps[0] + timedelta(hours=1) - now).total_seconds()))
        raise HTTPException(
            429,
            f"You have already sent {REPORTS_PER_HOUR} reports in the last hour. Please wait a few minutes before sending another.",
            headers={"Retry-After": str(wait)},
        )


# ----------------------------------------------------------------------------------------------- the layer
def _location(r: FieldReport, village: dict | None) -> tuple[float, float] | None:
    """Where to draw a report: its GPS fix when both halves are valid, otherwise its village's centre."""
    if r.lat is not None and r.lon is not None and _valid_pair(r.lat, r.lon):
        return float(r.lat), float(r.lon)
    if village:
        return village["lat"], village["lon"]
    return None


def _cells(core: Any) -> list[tuple[float, float]]:
    try:
        return [(float(c.lat), float(c.lon)) for c in (getattr(core, "cells", None) or [])]
    except (TypeError, ValueError, AttributeError):
        return []


def _person_key(r: FieldReport) -> Any:
    return r.person_id if r.person_id is not None else ("anon", r.id)


def _counted_reports(core: Any, minutes: int, now: datetime) -> list[dict]:
    """Reports in the window that pass the area rule, with strike duplicates (same person within 10 minutes) removed."""
    cutoff = now - timedelta(minutes=minutes)
    with session_scope() as s:
        rows = list(
            s.scalars(
                select(FieldReport).where(FieldReport.kind.in_(PUBLIC_KINDS), FieldReport.ts >= cutoff).order_by(FieldReport.ts, FieldReport.id).limit(MAX_ROWS)
            )
        )
        s.expunge_all()
    last_kept: dict[Any, datetime] = {}
    out: list[dict] = []
    for r in rows:
        village = core.villages.get(r.village_id) if r.village_id is not None else None
        if out_of_area(village, r.lat, r.lon):
            continue
        loc = _location(r, village)
        if loc is None:
            continue
        key = _person_key(r)
        if r.kind == "strike":
            prev = last_kept.get(key)
            if prev is not None and (r.ts - prev).total_seconds() < DEDUP_MIN * 60:
                continue
            last_kept[key] = r.ts
        out.append({"id": r.id, "kind": r.kind, "lat": loc[0], "lon": loc[1], "village_id": r.village_id, "village": village["name"] if village else None, "ts": r.ts, "person": key})
    return out


def _cluster(strikes: list[dict], cells: list[tuple[float, float]]) -> list[dict]:
    """Greedy clustering in time order: a strike joins the nearest cluster whose centre is within 10 km and whose latest
    report is at most 30 minutes older; otherwise it starts a new one. Returns internal records (see `_public`)."""
    clusters: list[dict] = []
    for r in strikes:
        best, best_d = None, CLUSTER_KM + 1
        for c in clusters:
            if (r["ts"] - c["last"]).total_seconds() > CLUSTER_MIN * 60:
                continue
            d = haversine_km(r["lat"], r["lon"], c["lat_sum"] / c["n"], c["lon_sum"] / c["n"])
            if d <= CLUSTER_KM and d < best_d:
                best, best_d = c, d
        if best is None:
            best = {"lat_sum": 0.0, "lon_sum": 0.0, "n": 0, "first": r["ts"], "last": r["ts"], "people": set(), "villages": Counter(), "village_ids": Counter()}
            clusters.append(best)
        best["lat_sum"] += r["lat"]
        best["lon_sum"] += r["lon"]
        best["n"] += 1
        best["last"] = max(best["last"], r["ts"])
        best["people"].add(r["person"])
        if r["village"]:
            best["villages"][r["village"]] += 1
        if r["village_id"] is not None:
            best["village_ids"][r["village_id"]] += 1
    for c in clusters:
        c["lat"], c["lon"] = c["lat_sum"] / c["n"], c["lon_sum"] / c["n"]
        dists = [haversine_km(c["lat"], c["lon"], la, lo) for la, lo in cells]
        c["nearest_cell_km"] = round(min(dists), 1) if dists else None
        c["matches_cell"] = bool(dists) and min(dists) <= MATCH_KM
        c["confirmed"] = c["matches_cell"] and len(c["people"]) >= CONFIRM_PEOPLE
    clusters.sort(key=lambda c: c["last"], reverse=True)
    return clusters


def _public(c: dict) -> dict:
    """What the API shows about a cluster. `people` is how many different people reported (a number, never who)."""
    return {
        "lat": round(c["lat"], 4),
        "lon": round(c["lon"], 4),
        "count": c["n"],
        "people": len(c["people"]),
        "kind": "strike",
        "first_ts": c["first"].isoformat(),
        "last_ts": c["last"].isoformat(),
        "villages": [name for name, _ in c["villages"].most_common()],
        "matches_cell": c["matches_cell"],
        "nearest_cell_km": c["nearest_cell_km"],
    }


def _compute(core: Any, minutes: int, now: datetime) -> tuple[dict, list[dict]]:
    minutes = max(1, min(1440, int(minutes)))
    counted = _counted_reports(core, minutes, now)
    strikes = [r for r in counted if r["kind"] == "strike"]
    clusters = _cluster(strikes, _cells(core))
    reports = []
    for r in sorted(counted, key=lambda r: (r["ts"], r["id"]), reverse=True):
        # injuries: about 1 km of precision (2 decimals); everything else about 100 m. Never a note, a person or a phone.
        nd = 2 if r["kind"] == "injury" else 3
        reports.append(
            {"id": r["id"], "kind": r["kind"], "lat": round(r["lat"], nd), "lon": round(r["lon"], nd), "village_id": r["village_id"], "village": r["village"], "ts": r["ts"].isoformat()}
        )
    layer = {
        "generated_at": now.isoformat(),
        "minutes": minutes,
        "drill": getattr(core, "mode", "live") == "sim",
        "reports": reports,
        "clusters": [_public(c) for c in clusters],
        "stats": {
            "strike_reports": len(strikes),
            "people_reporting": len({r["person"] for r in strikes}),
            "confirmed_clusters": sum(1 for c in clusters if c["confirmed"]),
        },
    }
    return layer, clusters


def build(core: Any, minutes: int = 180, now: datetime | None = None) -> dict:
    """The public layer. `core` needs `.villages`, `.clock`, `.cells` and `.mode`."""
    now = now or core.clock.now()
    return _compute(core, minutes, now)[0]


def layer(core: Any, minutes: int = 180) -> dict:
    """`build` with a few seconds of caching (the endpoint is public and the database can be a remote Postgres)."""
    minutes = max(1, min(1440, int(minutes)))
    hit = _cache.get(minutes)
    t = time.monotonic()
    if hit and t - hit[0] < CACHE_SECONDS:
        return hit[1]
    out = build(core, minutes)
    if len(_cache) > 32:
        _cache.clear()
    _cache[minutes] = (t, out)
    return out


def clear_cache() -> None:
    _cache.clear()


# ----------------------------------------------------------------------------------------------- dashboard feed
def summary_event(cluster: dict, drill: bool = False) -> str:
    """One line for the dashboard timeline, from a public cluster dict (as in the API's `clusters`)."""
    people = int(cluster.get("people") or cluster.get("count") or 1)
    place = (cluster.get("villages") or ["your area"])[0]
    who = "1 person" if people == 1 else f"{people} people"
    verb = "reports" if people == 1 else "report"
    if cluster.get("matches_cell"):
        tail = " (matches the tracked storm)"
    elif cluster.get("nearest_cell_km") is None:
        tail = " (no storm is tracked there yet)"
    else:
        tail = f" (about {round(cluster['nearest_cell_km'])} km from the nearest tracked storm)"
    return f"{'DRILL · ' if drill else ''}⚡ {who} near {place} {verb} lightning{tail}"


async def maybe_announce(core: Any, now: datetime | None = None, force: bool = False) -> int:
    """Put newly confirmed clusters on the dashboard feed. Safe to call every engine step: it works at most every 30 s.
    A cluster is announced when first confirmed (2 or more people, near a tracked storm) and again when 2 more people join.
    Returns how many events were emitted."""
    global _last_announce_run
    t = time.monotonic()
    if not force and t - _last_announce_run < ANNOUNCE_EVERY_S:
        return 0
    _last_announce_run = t
    now = now or core.clock.now()
    _, clusters = _compute(core, 60, now)
    for k in [k for k, (_, at) in _announced.items() if t - at > 6 * 3600]:
        _announced.pop(k)
    drill = getattr(core, "mode", "live") == "sim"
    sent = 0
    for c in clusters:
        if not c["confirmed"]:
            continue
        key = (c["first"].isoformat(), c["villages"].most_common(1)[0][0] if c["villages"] else "")
        people = len(c["people"])
        before = _announced.get(key, (0, 0.0))[0]
        if before and people < before + 2:
            continue
        _announced[key] = (people, t)
        pub = _public(c)
        vid = c["village_ids"].most_common(1)[0][0] if c["village_ids"] else None
        await core.emit("ground_truth", summary_event(pub, drill), "medium", vid, {"cluster": pub}, True)
        sent += 1
    return sent
