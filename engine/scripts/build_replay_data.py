"""Build the compact replay data the engine ships with, from the storm-history dataset.

    cd engine && python -m scripts.build_replay_data

Reads data/storm-history/{points.csv, hourly_thunder.csv} (made by build_storm_history.py) and the taluk
names in minchu/data/region.json, and writes minchu/data/storm_replay.json: only the thunder hours (taluk, IST hour,
CAPE, precipitation, gust) plus the taluk centres. The engine turns the strongest days into drill scenarios
(see minchu/replay.py). The data is model-derived (Open-Meteo), not observed lightning strikes.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

HISTORY = ROOT.parent / "data" / "storm-history"
REGION = ROOT / "minchu" / "data" / "region.json"
OUT = ROOT / "minchu" / "data" / "storm_replay.json"
NOTE = "Model-derived thunderstorm indicators from Open-Meteo's historical forecast archive, not observed lightning strikes."


def build(history_dir: Path = HISTORY, region_file: Path = REGION) -> dict:
    kn = {t["name"]: t.get("name_kn", "") for t in json.loads(region_file.read_text(encoding="utf-8")).get("taluks", [])}
    taluks: dict[str, dict] = {}
    with (history_dir / "points.csv").open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            taluks[r["point_id"]] = {"name": r["taluk"], "name_kn": kn.get(r["taluk"], ""), "district": r["district"], "lat": float(r["lat"]), "lon": float(r["lon"])}

    days: dict[str, list[list]] = {}
    with (history_dir / "hourly_thunder.csv").open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["point_id"] not in taluks:
                continue
            date, hh = r["time_ist"][:10], int(r["time_ist"][11:13])
            days.setdefault(date, []).append(
                [hh, r["point_id"], round(float(r["cape_jkg"] or 0)), round(float(r["precip_mm"] or 0), 1), round(float(r["gust_kmh"] or 0), 1)]
            )
    for rows in days.values():
        rows.sort(key=lambda x: (x[0], x[1]))

    card = json.loads((history_dir / "dataset.json").read_text(encoding="utf-8")) if (history_dir / "dataset.json").exists() else {}
    return {
        "note": NOTE,
        "source": card.get("source", "Open-Meteo Historical Forecast API (CC BY 4.0)"),
        "period": card.get("period", {}),
        "columns": ["hour_ist", "taluk_id", "cape_jkg", "precip_mm", "gust_kmh"],
        "taluks": taluks,
        "days": dict(sorted(days.items())),
    }


def main() -> int:
    data = build()
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_rows = sum(len(v) for v in data["days"].values())
    print(f"wrote {OUT.relative_to(ROOT.parent)}: {len(data['days'])} days, {n_rows} thunder taluk-hours, {len(data['taluks'])} taluks, {OUT.stat().st_size / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
