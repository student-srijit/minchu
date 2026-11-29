"""Build Minchu's bundled region dataset from OpenStreetMap (Overpass API).

Pulls every village/town in the pilot districts, tags each with its real taluk
and district (from OSM admin boundaries), and finds the nearest pucca shelter
(school, clinic, panchayat office, ...) with distance and direction so alert
messages can say "go to the government school 300 m north".

Usage:  python -m scripts.build_dataset            (from engine/)
Output: minchu/data/region.json
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import time
from pathlib import Path

import httpx

MIRRORS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
HEADERS = {"User-Agent": "minchu-dataset-builder/0.1", "Accept": "application/json"}
CACHE = Path(__file__).resolve().parent / ".cache"

# OSM relation ids for the pilot districts (admin_level=5).
DISTRICTS = {
    "Raichur": 2020694,
    "Yadgir": 3686856,
    "Koppal": 2020693,
}

SHELTER_KINDS = {
    "school": ("School", "ಶಾಲೆ"),
    "college": ("College", "ಕಾಲೇಜು"),
    "hospital": ("Hospital", "ಆಸ್ಪತ್ರೆ"),
    "clinic": ("Health centre", "ಆರೋಗ್ಯ ಕೇಂದ್ರ"),
    "doctors": ("Health centre", "ಆರೋಗ್ಯ ಕೇಂದ್ರ"),
    "townhall": ("Panchayat office", "ಪಂಚಾಯತ್ ಕಚೇರಿ"),
    "community_centre": ("Community hall", "ಸಮುದಾಯ ಭವನ"),
    "police": ("Police station", "ಪೊಲೀಸ್ ಠಾಣೆ"),
    "post_office": ("Post office", "ಅಂಚೆ ಕಚೇರಿ"),
    "bank": ("Bank", "ಬ್ಯಾಂಕ್"),
}


def overpass(query: str, retries: int = 12) -> list[dict]:
    """POST to Overpass, rotating mirrors; responses are cached so reruns resume."""
    CACHE.mkdir(exist_ok=True)
    key = CACHE / (hashlib.sha1(query.encode()).hexdigest()[:16] + ".json")
    if key.exists():
        return json.loads(key.read_text(encoding="utf-8"))
    for attempt in range(retries):
        url = MIRRORS[attempt % len(MIRRORS)]
        try:
            r = httpx.post(url, data={"data": query}, headers=HEADERS, timeout=httpx.Timeout(100, connect=10))
            if r.status_code == 200 and r.headers.get("content-type", "").startswith("application/json"):
                elements = r.json()["elements"]
                key.write_text(json.dumps(elements, ensure_ascii=False), encoding="utf-8")
                return elements
            print(f"  {url.split('/')[2]} -> {r.status_code}, trying next mirror...", file=sys.stderr)
        except (httpx.HTTPError, ValueError) as exc:  # network hiccup / bad JSON
            print(f"  {url.split('/')[2]} error {exc!r}, trying next mirror...", file=sys.stderr)
        time.sleep(2 + 2 * (attempt // len(MIRRORS)))
    raise RuntimeError("Overpass API failed on all mirrors")


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def stable_rand(key: str) -> float:
    """Deterministic 0..1 value from a string (so rebuilds are reproducible)."""
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


def estimate_population(osm_id: int, place: str, tags: dict) -> tuple[int, bool]:
    raw = tags.get("population", "").replace(",", "").strip()
    if raw.isdigit() and int(raw) > 0:
        return int(raw), False
    u = stable_rand(f"pop:{osm_id}")
    if place == "town":
        return int(15000 + u * 65000), True
    # log-normal-ish spread for villages: ~600 .. ~6000
    return int(math.exp(6.4 + u * 2.3)), True


def clean_name(tags: dict) -> tuple[str, str]:
    name = tags.get("name:en") or tags.get("name") or ""
    name_kn = tags.get("name:kn") or ""
    # Some OSM 'name' tags are already Kannada script; normalise.
    if name and any("ಀ" <= ch <= "೿" for ch in name):
        name_kn = name_kn or name
        name = tags.get("name:en") or tags.get("int_name") or name
    return name.strip(), name_kn.strip()


def main() -> None:
    out_path = Path(__file__).resolve().parents[1] / "minchu" / "data" / "region.json"
    districts_out, taluks_out, villages_out = [], [], []
    seen_osm: set[int] = set()

    for dname, rel_id in DISTRICTS.items():
        area_id = 3600000000 + rel_id
        print(f"[{dname}] fetching district + taluks...")
        drel = overpass(f"[out:json][timeout:120];rel({rel_id});out tags center;")[0]
        districts_out.append(
            {
                "name": dname,
                "name_kn": drel["tags"].get("name:kn", "").replace(" ಜಿಲ್ಲೆ", ""),
                "lat": drel.get("center", {}).get("lat"),
                "lon": drel.get("center", {}).get("lon"),
            }
        )
        taluks = overpass(
            f'[out:json][timeout:120];area(id:{area_id})->.d;'
            f'rel(area.d)["boundary"="administrative"]["admin_level"="6"];out tags center;'
        )
        for t in taluks:
            tname = t["tags"].get("name", "")
            for suffix in (" taluku", " Taluku", " taluka", " taluk", " Taluk"):
                tname = tname.replace(suffix, "")
            tname_kn = t["tags"].get("name:kn", "").replace(" ತಾಲೂಕು", "")
            print(f"  taluk {tname}...")
            t_area = 3600000000 + t["id"]
            try:
                places = overpass(
                    f'[out:json][timeout:120];area(id:{t_area})->.t;'
                    f'node["place"~"^(village|town)$"](area.t);out body;'
                )
            except RuntimeError:
                print(f"  !! skipping taluk {tname}: Overpass unavailable (rerun later to add it)")
                continue
            taluks_out.append(
                {
                    "name": tname,
                    "name_kn": tname_kn,
                    "district": dname,
                    "lat": t.get("center", {}).get("lat"),
                    "lon": t.get("center", {}).get("lon"),
                    "village_count": 0,
                }
            )
            for p in places:
                if p["id"] in seen_osm:
                    continue
                name, name_kn = clean_name(p.get("tags", {}))
                if not name and not name_kn:
                    continue
                seen_osm.add(p["id"])
                pop, est = estimate_population(p["id"], p["tags"]["place"], p["tags"])
                villages_out.append(
                    {
                        "osm_id": p["id"],
                        "name": name or name_kn,
                        "name_kn": name_kn,
                        "place": p["tags"]["place"],
                        "lat": round(p["lat"], 6),
                        "lon": round(p["lon"], 6),
                        "taluk": tname,
                        "taluk_kn": tname_kn,
                        "district": dname,
                        "district_kn": districts_out[-1]["name_kn"],
                        "population": pop,
                        "population_estimated": est,
                    }
                )
                taluks_out[-1]["village_count"] += 1
            time.sleep(1.0)  # be polite to the public Overpass instance

    # ---- shelters (pucca buildings), fetched per district area to keep queries small ----
    kinds = "|".join(SHELTER_KINDS)
    print("fetching shelters...")
    shelters_raw: list[dict] = []
    for dname, rel_id in DISTRICTS.items():
        a = 3600000000 + rel_id
        try:
            shelters_raw += overpass(
                f'[out:json][timeout:180];area(id:{a})->.d;(node["amenity"~"^({kinds})$"](area.d);'
                f'way["amenity"~"^({kinds})$"](area.d););out center tags;'
            )
        except RuntimeError:
            print(f"  !! shelters for {dname} unavailable (villages there fall back to 'nearest pucca house')")
    shelters = []
    for s in shelters_raw:
        lat = s.get("lat") or s.get("center", {}).get("lat")
        lon = s.get("lon") or s.get("center", {}).get("lon")
        if lat is None:
            continue
        kind = s["tags"]["amenity"]
        label_en, label_kn = SHELTER_KINDS[kind]
        name, name_kn = clean_name(s["tags"])
        shelters.append(
            {
                "kind": kind,
                "name": name or label_en,
                "name_kn": name_kn or label_kn,
                "lat": lat,
                "lon": lon,
            }
        )
    print(f"  {len(shelters)} shelters")

    # nearest shelter per village (simple grid bucketing keeps this fast)
    bucket: dict[tuple[int, int], list[dict]] = {}
    for s in shelters:
        bucket.setdefault((int(s["lat"] * 20), int(s["lon"] * 20)), []).append(s)
    for v in villages_out:
        best, best_d = None, 1e18
        bi, bj = int(v["lat"] * 20), int(v["lon"] * 20)
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for s in bucket.get((bi + di, bj + dj), []):
                    d = haversine_m(v["lat"], v["lon"], s["lat"], s["lon"])
                    if d < best_d:
                        best, best_d = s, d
        if best and best_d <= 3500:
            v["shelter"] = {
                "kind": best["kind"],
                "name": best["name"],
                "name_kn": best["name_kn"],
                "lat": round(best["lat"], 6),
                "lon": round(best["lon"], 6),
                "distance_m": int(round(best_d, -1)),
                "bearing": round(bearing_deg(v["lat"], v["lon"], best["lat"], best["lon"])),
            }
        else:
            v["shelter"] = None  # message falls back to "nearest pucca building"

    villages_out.sort(key=lambda v: (v["district"], v["taluk"], v["name"]))
    for i, v in enumerate(villages_out, start=1):
        v["id"] = i

    data = {
        "source": "OpenStreetMap contributors (ODbL) via Overpass API",
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "region": "Kalyana-Karnataka pilot (Raichur, Yadgir, Koppal)",
        "districts": districts_out,
        "taluks": taluks_out,
        "villages": villages_out,
    }
    out_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with_shelter = sum(1 for v in villages_out if v["shelter"])
    print(
        f"wrote {out_path} - {len(districts_out)} districts, {len(taluks_out)} taluks, "
        f"{len(villages_out)} villages ({with_shelter} with a mapped shelter)"
    )


if __name__ == "__main__":
    main()
