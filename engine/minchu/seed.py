"""First-run seeding: real villages from the bundled OSM dataset, synthetic
registered villagers (clearly marked, never really called), demo people for
live demos, and village beacons."""

from __future__ import annotations

import json
import logging
import random
from datetime import datetime

from sqlalchemy import func, insert, select

from .config import DATA_DIR, settings
from .db import Beacon, Person, Village, session_scope, startup_lock, sync_sequences
from .geo import haversine_km
from .simulator import SCENARIOS

log = logging.getLogger("minchu.seed")

MALE = [
    ("Basavaraj", "ಬಸವರಾಜ"), ("Mallikarjun", "ಮಲ್ಲಿಕಾರ್ಜುನ"), ("Hanumanthappa", "ಹನುಮಂತಪ್ಪ"),
    ("Shivappa", "ಶಿವಪ್ಪ"), ("Ningappa", "ನಿಂಗಪ್ಪ"), ("Yallappa", "ಯಲ್ಲಪ್ಪ"), ("Mahadevappa", "ಮಹಾದೇವಪ್ಪ"),
    ("Siddappa", "ಸಿದ್ದಪ್ಪ"), ("Bheemappa", "ಭೀಮಪ್ಪ"), ("Amaresh", "ಅಮರೇಶ"), ("Veeresh", "ವೀರೇಶ"),
    ("Shankrappa", "ಶಂಕ್ರಪ್ಪ"), ("Ayyappa", "ಅಯ್ಯಪ್ಪ"), ("Mareppa", "ಮರೆಪ್ಪ"), ("Ramesh", "ರಮೇಶ"),
    ("Hussain", "ಹುಸೇನ್"), ("Imam", "ಇಮಾಮ್"), ("Devendrappa", "ದೇವೇಂದ್ರಪ್ಪ"), ("Sharanappa", "ಶರಣಪ್ಪ"),
    ("Chandrashekar", "ಚಂದ್ರಶೇಖರ"), ("Nagaraj", "ನಾಗರಾಜ"), ("Gurulingappa", "ಗುರುಲಿಂಗಪ್ಪ"),
]
FEMALE = [
    ("Basamma", "ಬಸಮ್ಮ"), ("Yellamma", "ಯಲ್ಲಮ್ಮ"), ("Hanamavva", "ಹನಮವ್ವ"), ("Shantamma", "ಶಾಂತಮ್ಮ"),
    ("Lakshmi", "ಲಕ್ಷ್ಮಿ"), ("Gangamma", "ಗಂಗಮ್ಮ"), ("Renuka", "ರೇಣುಕಾ"), ("Parvati", "ಪಾರ್ವತಿ"),
    ("Nagamma", "ನಾಗಮ್ಮ"), ("Sharanamma", "ಶರಣಮ್ಮ"), ("Mahadevi", "ಮಹಾದೇವಿ"), ("Savitri", "ಸಾವಿತ್ರಿ"),
    ("Fatima", "ಫಾತಿಮಾ"), ("Huligemma", "ಹುಲಿಗೆಮ್ಮ"), ("Durgamma", "ದುರ್ಗಮ್ಮ"), ("Kamala", "ಕಮಲಾ"),
    ("Sunita", "ಸುನೀತಾ"), ("Bhagyashree", "ಭಾಗ್ಯಶ್ರೀ"),
]
VOLUNTEER_NOTES = ["ASHA worker", "Anganwadi teacher", "Gram panchayat member", "School teacher", "Youth club", "SHG leader"]

DEMO_PEOPLE = {
    "raichur_squall": ("Basamma", "ಬಸಮ್ಮ", "Cotton farmer, 46. Keypad phone. Works in an open field 6am-2pm."),
    "yadgir_supercell": ("Hanumanthappa", "ಹನುಮಂತಪ್ಪ", "Shepherd, 52. Grazes sheep on open land all day."),
    "koppal_popcorn": ("Gangamma", "ಗಂಗಮ್ಮ", "Farm labourer, 38. Transplants paddy with a group of 12 women."),
}


def load_region() -> dict:
    import os
    from pathlib import Path

    path = Path(os.environ.get("MINCHU_REGION_FILE") or DATA_DIR / "region.json")
    return json.loads(path.read_text(encoding="utf-8"))


PREFERRED_SHELTERS = {"school", "hospital", "clinic", "community_centre", "townhall"}


def nearest_village(villages: list[Village], lat: float, lon: float, need_kn: bool = True) -> Village:
    """Demo villager's home: prefer a nearby village whose alert can name a real
    school / hospital / community hall, so the demo call says exactly where to go."""
    pool = [v for v in villages if (v.name_kn or not need_kn) and v.place == "village"] or villages
    named = [v for v in pool if v.shelter and v.shelter.get("kind") in PREFERRED_SHELTERS and haversine_km(v.lat, v.lon, lat, lon) <= 6]
    return min(named or pool, key=lambda v: haversine_km(v.lat, v.lon, lat, lon))


def seed_if_empty() -> None:
    """Seed a brand-new database once. Safe to call on every boot and from two instances at once: the
    startup lock makes a second instance wait and then find the villages already there."""
    with startup_lock():
        _seed_if_empty()
        sync_sequences()  # explicit ids were inserted: keep Postgres' counters ahead of them


def _seed_if_empty() -> None:
    with session_scope() as s:
        if s.scalar(select(func.count()).select_from(Village)):
            return
    region = load_region()
    log.info("seeding %d villages from %s", len(region["villages"]), region["source"])
    rng = random.Random(42)
    with session_scope() as s:
        s.execute(
            insert(Village),
            [
                {
                    "id": v["id"],
                    "osm_id": v.get("osm_id"),
                    "name": v["name"],
                    "name_kn": v.get("name_kn", ""),
                    "place": v.get("place", "village"),
                    "lat": v["lat"],
                    "lon": v["lon"],
                    "taluk": v["taluk"],
                    "taluk_kn": v.get("taluk_kn", ""),
                    "district": v["district"],
                    "district_kn": v.get("district_kn", ""),
                    "population": v.get("population", 0),
                    "population_estimated": v.get("population_estimated", True),
                    "shelter": v.get("shelter"),
                }
                for v in region["villages"]
            ],
        )
        villages = list(s.scalars(select(Village)))
        if settings.seed_demo:  # fake villagers, demo people and the demo beacon: never in a live deployment
            rows = []
            now = datetime.utcnow()
            pid = 1
            for v in villages:
                n = max(3, min(14, round(v.population / 450)))
                te_share = 0.3 if v.lon > 77.3 else 0.03
                for k in range(n + 1):
                    is_vol = k == 0
                    female = rng.random() < 0.48
                    name, name_kn = rng.choice(FEMALE if female else MALE)
                    r = rng.random()
                    lang = "te" if r < te_share else ("hi" if r < te_share + 0.05 else "kn")
                    if is_vol:
                        role = "volunteer"
                        channels = "app,sms"
                        keypad = False
                        notes = rng.choice(VOLUNTEER_NOTES)
                    else:
                        q = rng.random()
                        role = "farmer" if q < 0.72 else ("labourer" if q < 0.93 else "shepherd")
                        keypad = rng.random() < 0.7
                        channels = "voice,sms" if keypad else rng.choice(["voice,sms", "voice,telegram", "voice,whatsapp"])
                        notes = ""
                    rows.append(
                        {
                            "id": pid,
                            "name": name,
                            "name_kn": name_kn,
                            "phone": f"SIM-{pid:06d}",
                            "village_id": v.id,
                            "language": lang,
                            "role": role,
                            "channels": channels,
                            "keypad_phone": keypad,
                            "is_synthetic": True,
                            "is_demo": False,
                            "notes": notes,
                            "created_at": now,
                        }
                    )
                    pid += 1
            s.execute(insert(Person), rows)
            sync_sequences(("people",), s)  # the demo people below are added without ids
            log.info("seeded %d synthetic villagers", len(rows))

            # demo people (non-synthetic: they ring the phone simulator or a real phone)
            for sid, (name, name_kn, notes) in DEMO_PEOPLE.items():
                sc = SCENARIOS[sid]
                v = nearest_village(villages, *sc.demo_point)
                primary = sid == "raichur_squall"
                phone = (settings.demo_phones[0] if settings.demo_phones else "") if primary else ""
                s.add(
                    Person(
                        name=name,
                        name_kn=name_kn,
                        phone=phone,
                        village_id=v.id,
                        language=settings.demo_language if primary else "kn",
                        role="farmer" if sid != "yadgir_supercell" else "shepherd",
                        channels="voice,sms" if phone else "voice",
                        keypad_phone=True,
                        is_synthetic=False,
                        is_demo=True,
                        notes=notes,
                    )
                )
                if primary:
                    s.add(
                        Person(
                            name="Ravi Kumar",
                            name_kn="ರವಿ ಕುಮಾರ್",
                            phone="",
                            village_id=v.id,
                            language="kn",
                            role="volunteer",
                            channels="app",
                            keypad_phone=False,
                            is_synthetic=False,
                            is_demo=True,
                            notes="Minchu Mitra (village volunteer), Gram panchayat member",
                        )
                    )
                s.add(Beacon(id="BCN-DEMO" if primary else f"BCN-{v.id:04d}", village_id=v.id, name=f"{v.name} beacon", is_virtual=True))


        # one beacon at each taluk's biggest settlement
        best: dict[str, Village] = {}
        for v in villages:
            cur = best.get(v.taluk)
            if cur is None or (v.place == "town", v.population) > (cur.place == "town", cur.population):
                best[v.taluk] = v
        existing = {b.village_id for b in s.scalars(select(Beacon))}
        for v in best.values():
            if v.id not in existing:
                s.add(Beacon(id=f"BCN-{v.id:04d}", village_id=v.id, name=f"{v.name} beacon", is_virtual=True))
    log.info("seed complete")


def sync_demo_phone() -> None:
    """Keep the primary demo person's phone in sync with MINCHU_DEMO_PHONE."""
    with session_scope() as s:
        p = s.scalar(select(Person).where(Person.is_demo.is_(True), Person.role != "volunteer").order_by(Person.id))
        if p is None:
            return
        want = settings.demo_phones[0] if settings.demo_phones else ""
        if p.phone != want:
            p.phone = want
            p.channels = "voice"
            p.language = settings.demo_language
