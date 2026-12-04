"""Test setup: an isolated SQLite DB, no network (TTS/weather/AI off), and a
small synthetic region laid across the default scenario's storm path."""

from __future__ import annotations

import json
import os
import sys
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

import pytest

TMP = Path(tempfile.mkdtemp(prefix="minchu-test-"))


def _test_database_url() -> str:
    """SQLite by default. MINCHU_TEST_DATABASE_URL runs the whole suite on Postgres instead. The suite writes fake
    people and alerts, so it refuses any database whose name does not contain "test" (never point it at production)."""
    url = os.environ.get("MINCHU_TEST_DATABASE_URL", "").strip()
    if not url:
        return f"sqlite:///{(TMP / 'test.db').as_posix()}"
    from sqlalchemy.engine import make_url  # not minchu.*: importing it here would read the settings before they are set below

    name = make_url(url.replace("postgres://", "postgresql://", 1)).database or ""
    if "test" not in name.lower():
        raise RuntimeError(f"MINCHU_TEST_DATABASE_URL points at database '{name}': the test suite only runs on a database whose name contains 'test'")
    return url


os.environ.update(
    {
        "DATABASE_URL": _test_database_url(),
        "MINCHU_GTTS": "0",
        "MINCHU_WEATHER_PANEL": "0",
        "MINCHU_SIMULATE_RESPONSES": "1",
        "MINCHU_MODE": "sim",
        "MINCHU_SEED_DEMO": "1",
        "GROQ_API_KEY": "",
        "TELEGRAM_BOT_TOKEN": "",
        "MQTT_ENABLED": "0",
        "MINCHU_DEMO_PHONE": "",
        "MINCHU_REGION_FILE": str(TMP / "region.json"),
        "MINCHU_AUDIO_DIR": str(TMP / "audio"),
    }
)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def _make_region() -> dict:
    villages = []
    vid = 1
    # 9 x 10 grid over Sindhanur - Manvi - Raichur (the raichur_squall path)
    for i in range(9):
        for j in range(10):
            lat = 15.45 + i * 0.1
            lon = 76.45 + j * 0.1
            taluk = "Sindhanuru" if lon < 76.85 else ("Manvi" if lat < 16.1 else "Rayachuru")
            villages.append(
                {
                    "id": vid,
                    "osm_id": 1000 + vid,
                    "name": f"Village{vid}",
                    "name_kn": f"ಗ್ರಾಮ{vid}",
                    "place": "town" if vid % 23 == 0 else "village",
                    "lat": round(lat, 4),
                    "lon": round(lon, 4),
                    "taluk": taluk,
                    "taluk_kn": "",
                    "district": "Raichur",
                    "district_kn": "ರಾಯಚೂರು",
                    "population": 1500 + 37 * vid,
                    "population_estimated": True,
                    "shelter": {"kind": "school", "name": "Govt School", "name_kn": "ಸರ್ಕಾರಿ ಶಾಲೆ", "lat": lat + 0.002, "lon": lon, "distance_m": 220, "bearing": 0}
                    if vid % 3
                    else None,
                }
            )
            vid += 1
    # Yadgir + Koppal demo points so every scenario has a demo villager
    for name, lat, lon, district in (("YadgirDemo", 16.6, 76.86, "Yadgir"), ("KoppalDemo", 15.47, 76.33, "Koppal")):
        villages.append(
            {"id": vid, "osm_id": 5000 + vid, "name": name, "name_kn": "ಡೆಮೊ", "place": "village", "lat": lat, "lon": lon, "taluk": district,
             "taluk_kn": "", "district": district, "district_kn": "", "population": 2000, "population_estimated": True, "shelter": None}
        )
        vid += 1
    return {"source": "test", "built_at": "", "region": "test", "districts": [], "taluks": [], "villages": villages}


(TMP / "region.json").write_text(json.dumps(_make_region(), ensure_ascii=False), encoding="utf-8")


class FakeClock:
    """Deterministic stand-in for SimClock; tests move time explicitly."""

    def __init__(self, start: datetime | None = None) -> None:
        self.t = start or datetime(2026, 9, 14, 13, 0, 0)
        self.speed = 1.0

    def now(self) -> datetime:
        return self.t

    def advance(self, minutes: float) -> None:
        self.t += timedelta(minutes=minutes)

    def set_speed(self, speed: float) -> None:
        self.speed = speed

    def reset(self, start: datetime | None = None, speed: float | None = None) -> None:
        if speed is not None:
            self.speed = speed


@pytest.fixture(scope="session")
def seeded():
    from minchu.db import init_db
    from minchu.seed import seed_if_empty

    init_db()
    seed_if_empty()
    return True


@pytest.fixture()
def core(seeded):
    from minchu.core import Core
    from minchu.realtime import Hub

    c = Core(Hub())
    c.load()
    c.clock = FakeClock()
    return c
