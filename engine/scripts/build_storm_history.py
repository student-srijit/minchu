"""Build the Minchu storm-history dataset: hourly thunderstorm indicators for the 20 taluks of
Raichur, Yadgir and Koppal, from the free Open-Meteo *historical forecast* archive (model-derived;
these are not lightning-strike detections, see data/storm-history/README.md).

    cd engine && python -m scripts.build_storm_history [--start 2025-10-05] [--end 2026-11-27]

Why the default start is 2025-10-05: before that date the archive's weather_code never reports a
thunderstorm (not even in monsoon, while CAPE is present), so earlier years would show a false "zero
thunder". From 2025-10-05 the codes are consistent. `lightning_potential` is left out: the archive
returns it empty. Check this again before extending the period backwards.

Writes into data/storm-history/: points.csv, hourly_thunder.csv, daily_summary.csv, regional_days.csv
and dataset.json (the machine-readable card). Re-running overwrites them; needs internet, no key.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent / "data" / "storm-history"
API = "https://historical-forecast-api.open-meteo.com/v1/forecast"
VARS = ["weather_code", "cape", "precipitation", "temperature_2m", "wind_gusts_10m"]
FIRST_CONSISTENT_DAY = "2025-10-05"  # see the module docstring
THUNDER_CODES = {95, 96, 99}  # WMO: thunderstorm, with slight/heavy hail
BATCH = 5  # locations per request: keeps each call small and polite
UA = {"User-Agent": "MinchuLightningWarning/1.0 github.com/student-srijit/minchu"}


def get(client: httpx.Client, params: dict) -> list[dict]:
    for attempt in range(6):
        r = client.get(API, params=params)
        if r.status_code == 429:
            wait = 20 * (attempt + 1)
            print(f"  rate limited, waiting {wait}s", flush=True)
            time.sleep(wait)
            continue
        r.raise_for_status()
        data = r.json()
        return data if isinstance(data, list) else [data]
    raise RuntimeError("Open-Meteo kept answering 429")


def year_chunks(start: date, end: date):
    s = start
    while s <= end:
        e = min(date(s.year, 12, 31), end)
        yield s, e
        s = e + timedelta(days=1)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default=FIRST_CONSISTENT_DAY)
    ap.add_argument("--end", default=(date.today() - timedelta(days=3)).isoformat())
    a = ap.parse_args()
    start, end = date.fromisoformat(a.start), date.fromisoformat(a.end)

    region = json.loads((ROOT / "minchu" / "data" / "region.json").read_text(encoding="utf-8"))
    points = [{"point_id": f"T{i + 1:02d}", "taluk": t["name"], "district": t["district"], "lat": round(t["lat"], 4), "lon": round(t["lon"], 4)} for i, t in enumerate(region["taluks"])]
    OUT.mkdir(parents=True, exist_ok=True)

    hourly_rows: list[dict] = []
    daily: dict[tuple[str, str], dict] = {}
    total_hours = 0
    with httpx.Client(timeout=90, headers=UA) as client:
        for s, e in year_chunks(start, end):
            for b in range(0, len(points), BATCH):
                grp = points[b : b + BATCH]
                print(f"{s} .. {e}  points {grp[0]['point_id']}-{grp[-1]['point_id']}", flush=True)
                res = get(
                    client,
                    {
                        "latitude": ",".join(str(p["lat"]) for p in grp),
                        "longitude": ",".join(str(p["lon"]) for p in grp),
                        "start_date": s.isoformat(),
                        "end_date": e.isoformat(),
                        "hourly": ",".join(VARS),
                        "timezone": "Asia/Kolkata",
                    },
                )
                for p, d in zip(grp, res):
                    h = d["hourly"]
                    for i, ts in enumerate(h["time"]):
                        total_hours += 1
                        code, cape = h["weather_code"][i], h["cape"][i]
                        rain, temp, gust = h["precipitation"][i], h["temperature_2m"][i], h["wind_gusts_10m"][i]
                        day = ts[:10]
                        row = daily.setdefault(
                            (p["point_id"], day),
                            {"point_id": p["point_id"], "taluk": p["taluk"], "district": p["district"], "date": day, "thunder_hours": 0, "first_thunder_hour": "", "last_thunder_hour": "",
                             "max_cape_jkg": 0.0, "precip_mm": 0.0, "max_gust_kmh": 0.0},
                        )
                        row["max_cape_jkg"] = max(row["max_cape_jkg"], cape or 0.0)
                        row["precip_mm"] = round(row["precip_mm"] + (rain or 0.0), 2)
                        row["max_gust_kmh"] = max(row["max_gust_kmh"], gust or 0.0)
                        if code in THUNDER_CODES:
                            row["thunder_hours"] += 1
                            hh = ts[11:13]
                            row["first_thunder_hour"] = row["first_thunder_hour"] or hh
                            row["last_thunder_hour"] = hh
                            hourly_rows.append(
                                {"time_ist": ts.replace("T", " "), "point_id": p["point_id"], "taluk": p["taluk"], "weather_code": code, "cape_jkg": cape,
                                 "precip_mm": rain, "temp_c": temp, "gust_kmh": gust}
                            )
                time.sleep(1.5)

    def write(name: str, rows: list[dict]) -> None:
        with (OUT / name).open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
        print(f"wrote {name}: {len(rows):,} rows")

    write("points.csv", points)
    hourly_rows.sort(key=lambda r: (r["time_ist"], r["point_id"]))
    write("hourly_thunder.csv", hourly_rows)
    daily_rows = sorted(daily.values(), key=lambda r: (r["date"], r["point_id"]))
    write("daily_summary.csv", daily_rows)

    # regional view: one row per day with any thunder anywhere; "widespread" = at least 3 taluks
    by_day: dict[str, list[dict]] = defaultdict(list)
    for r in daily_rows:
        if r["thunder_hours"]:
            by_day[r["date"]].append(r)
    hours_by_day: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for r in hourly_rows:
        hours_by_day[r["time_ist"][:10]][r["time_ist"][11:13]] += 1
    regional = []
    for day, rows in sorted(by_day.items()):
        peak_hour = max(hours_by_day[day].items(), key=lambda kv: kv[1])[0]
        regional.append(
            {"date": day, "taluks_with_thunder": len(rows), "widespread": len(rows) >= 3, "thunder_taluk_hours": sum(r["thunder_hours"] for r in rows),
             "peak_hour_ist": peak_hour, "max_cape_jkg": max(r["max_cape_jkg"] for r in rows), "max_gust_kmh": max(r["max_gust_kmh"] for r in rows),
             "taluks": ";".join(sorted(r["taluk"] for r in rows))}
        )
    write("regional_days.csv", regional)

    card = {
        "name": "Minchu storm history: Raichur, Yadgir, Koppal",
        "built_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "points": len(points),
        "hours_per_point": total_hours // len(points),
        "thunder_hours": len(hourly_rows),
        "thunder_days_any_taluk": len(regional),
        "widespread_days": sum(1 for r in regional if r["widespread"]),
        "source": "Open-Meteo Historical Forecast API (open-meteo.com), CC BY 4.0",
        "kind": "model-derived thunderstorm indicators (WMO weather_code 95/96/99 and CAPE), not observed lightning strikes",
    }
    (OUT / "dataset.json").write_text(json.dumps(card, indent=2), encoding="utf-8")
    print(json.dumps(card, indent=2))


if __name__ == "__main__":
    sys.exit(main())
