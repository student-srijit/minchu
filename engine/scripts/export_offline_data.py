"""Export the data the mobile app bundles so it works with no network:
villages (+ nearest shelter, pre-worded) and the alert templates.

    cd engine && .venv/Scripts/python -m scripts.export_offline_data
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from minchu.messages import TEMPLATES, shelter_phrase  # noqa: E402

OUT = ROOT.parent / "mobile" / "assets" / "data"
KEEP = ("warning", "danger", "watch", "all_clear", "confirm_safe", "confirm_help")


def main() -> None:
    region = json.loads((ROOT / "minchu" / "data" / "region.json").read_text(encoding="utf-8"))
    villages = []
    for v in region["villages"]:
        sh = v.get("shelter")
        villages.append(
            {
                "id": v["id"],
                "name": v["name"],
                "kn": v.get("name_kn", ""),
                "taluk": v["taluk"],
                "taluk_kn": v.get("taluk_kn", ""),
                "district": v["district"],
                "lat": round(v["lat"], 5),
                "lon": round(v["lon"], 5),
                "pop": v.get("population", 0),
                "shelter": (
                    {
                        "kind": sh["kind"],
                        "name": sh["name"],
                        "name_kn": sh.get("name_kn", ""),
                        "lat": round(sh["lat"], 5),
                        "lon": round(sh["lon"], 5),
                        "distance_m": sh["distance_m"],
                        "bearing": sh["bearing"],
                    }
                    if sh
                    else None
                ),
                "st": {lang: shelter_phrase(sh, lang) for lang in ("kn", "en")},
            }
        )
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "villages.json").write_text(json.dumps(villages, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "messages.json").write_text(json.dumps({k: TEMPLATES[k] for k in KEEP}, ensure_ascii=False, indent=1), encoding="utf-8")
    size = (OUT / "villages.json").stat().st_size
    print(f"villages: {len(villages)} ({size / 1024:.0f} KB), templates: {len(KEEP)}")


if __name__ == "__main__":
    main()
