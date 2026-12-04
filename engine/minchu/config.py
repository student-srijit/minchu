"""Runtime configuration, read from environment variables (and an optional .env file).

Everything Minchu uses is free. Every external service is optional: with no keys at all it
runs on free weather feeds (Open-Meteo, MET Norway) and the template alerts. Each free key you
add switches one capability on: TELEGRAM_BOT_TOKEN (the alert channel), GROQ_API_KEY (the officer
brief, speech-to-text, "Ask Minchu") and DATABASE_URL (a free Postgres so data survives restarts).
"""

from __future__ import annotations

import importlib.util
import os
from dataclasses import dataclass, field
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = Path(__file__).resolve().parent / "data"


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader (KEY=VALUE lines); real env vars always win."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


_load_dotenv(ENGINE_DIR / ".env")


def _bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default



def normalize_phone(phone: str) -> str:
    """Digits and a leading '+' only; a bare 10-digit-or-longer Indian number gets +91 (same rule the API uses)."""
    p = "".join(ch for ch in (phone or "") if ch.isdigit() or ch == "+")
    if p and not p.startswith("+"):
        p = "+91" + p[-10:] if len(p) >= 10 else p
    return p


@dataclass
class Settings:
    database_url: str = field(
        default_factory=lambda: os.environ.get(
            "DATABASE_URL", f"sqlite:///{(ENGINE_DIR / 'var' / 'minchu.db').as_posix()}"
        )
    )
    mode: str = field(default_factory=lambda: os.environ.get("MINCHU_MODE", "live"))
    # Fake villagers, demo people and demo beacons exist only when this is on (development, tests, drills
    # on a private copy). A live deployment keeps only real reference data and real registrations.
    seed_demo: bool = field(default_factory=lambda: _bool("MINCHU_SEED_DEMO", False))
    sim_speed: float = field(default_factory=lambda: _float("MINCHU_SIM_SPEED", 12.0))
    default_scenario: str = field(
        default_factory=lambda: os.environ.get("MINCHU_SCENARIO", "raichur_squall")
    )
    autostart_scenario: bool = field(default_factory=lambda: _bool("MINCHU_AUTOSTART", False))
    simulate_responses: bool = field(default_factory=lambda: _bool("MINCHU_SIMULATE_RESPONSES", True))
    public_base_url: str = field(
        default_factory=lambda: (os.environ.get("PUBLIC_BASE_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")
    )
    admin_token: str = field(default_factory=lambda: os.environ.get("MINCHU_ADMIN_TOKEN", ""))
    cors_origins: str = field(default_factory=lambda: os.environ.get("MINCHU_CORS_ORIGINS", "*"))

    # MINCHU_DEMO_PHONE: the numbers an OPTIONAL Twilio trial may call (comma-separated, E.164, e.g.
    # "+919876543210,+919812345678"): the operator's own verified phones. Nothing is ever dialled outside this list.
    # In development the first one is also the seeded demo person's phone.
    demo_phone: str = field(default_factory=lambda: os.environ.get("MINCHU_DEMO_PHONE", ""))
    demo_language: str = field(default_factory=lambda: os.environ.get("MINCHU_DEMO_LANGUAGE", "kn"))

    # Twilio TRIAL (optional, demo calls only; not free forever): one verified number rings in Kannada with press-1 to confirm.
    # Everything else in Minchu is free and works without it. See channels/twilio.py: only MINCHU_DEMO_PHONE numbers are reachable.
    twilio_sid: str = field(default_factory=lambda: os.environ.get("TWILIO_ACCOUNT_SID", ""))
    twilio_token: str = field(default_factory=lambda: os.environ.get("TWILIO_AUTH_TOKEN", ""))
    twilio_from: str = field(default_factory=lambda: os.environ.get("TWILIO_FROM_NUMBER", ""))
    twilio_validate: bool = field(default_factory=lambda: _bool("TWILIO_VALIDATE_SIGNATURE", True))

    # Telegram bot (free): self-registration, alerts with a voice note + "I'm safe" buttons, Ask Minchu
    telegram_token: str = field(default_factory=lambda: os.environ.get("TELEGRAM_BOT_TOKEN", ""))

    # Groq (free tier): officer situation brief and storm report, Kannada/Hindi/Telugu speech-to-text
    # (Whisper) and "Ask Minchu" safety answers. Alerts never depend on it: they use fixed templates.
    groq_key: str = field(default_factory=lambda: os.environ.get("GROQ_API_KEY", ""))
    groq_model: str = field(default_factory=lambda: os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile"))
    # Web Push (free). VAPID_PRIVATE_KEY is optional: without it a key is generated once and kept in the database.
    vapid_private_key: str = field(default_factory=lambda: os.environ.get("VAPID_PRIVATE_KEY", ""))
    vapid_subject: str = field(default_factory=lambda: os.environ.get("VAPID_SUBJECT", "https://github.com/student-srijit/minchu"))
    groq_stt_model: str = field(default_factory=lambda: os.environ.get("GROQ_STT_MODEL", "whisper-large-v3"))

    # Google Translate text-to-speech (gTTS, free): the voice notes and in-app audio
    gtts_enabled: bool = field(default_factory=lambda: _bool("MINCHU_GTTS", True))

    # MQTT for ESP32 beacons (public HiveMQ broker by default)
    mqtt_enabled: bool = field(default_factory=lambda: _bool("MQTT_ENABLED", False))
    mqtt_host: str = field(default_factory=lambda: os.environ.get("MQTT_HOST", "broker.hivemq.com"))
    mqtt_port: int = field(default_factory=lambda: int(os.environ.get("MQTT_PORT", "1883")))
    mqtt_prefix: str = field(default_factory=lambda: os.environ.get("MQTT_PREFIX", "minchu/demo"))

    # Live weather (Open-Meteo, free, no key)
    live_refresh_s: float = field(default_factory=lambda: _float("MINCHU_LIVE_REFRESH_S", 900))
    live_grid_step: float = field(default_factory=lambda: _float("MINCHU_LIVE_GRID_STEP", 0.25))
    weather_panel: bool = field(default_factory=lambda: _bool("MINCHU_WEATHER_PANEL", True))

    # Alerting thresholds
    strike_buffer_km: float = field(default_factory=lambda: _float("MINCHU_STRIKE_BUFFER_KM", 8.0))
    warning_minutes: float = field(default_factory=lambda: _float("MINCHU_WARNING_MIN", 30.0))
    watch_minutes: float = field(default_factory=lambda: _float("MINCHU_WATCH_MIN", 60.0))
    all_clear_minutes: float = field(default_factory=lambda: _float("MINCHU_ALL_CLEAR_MIN", 30.0))
    danger_strike_km: float = field(default_factory=lambda: _float("MINCHU_DANGER_STRIKE_KM", 10.0))
    call_timeout_s: float = field(default_factory=lambda: _float("MINCHU_CALL_TIMEOUT_S", 75.0))
    max_attempts: int = field(default_factory=lambda: int(os.environ.get("MINCHU_MAX_ATTEMPTS", "3")))
    retry_after_min: float = field(default_factory=lambda: _float("MINCHU_RETRY_AFTER_MIN", 3.0))

    audio_dir: Path = field(default_factory=lambda: Path(os.environ.get("MINCHU_AUDIO_DIR") or ENGINE_DIR / "var" / "audio"))

    @property
    def telegram_enabled(self) -> bool:
        return bool(self.telegram_token)

    @property
    def twilio_enabled(self) -> bool:
        return bool(self.twilio_sid and self.twilio_token and self.twilio_from)

    @property
    def demo_phones(self) -> list[str]:
        """The approved demo numbers, normalised (see MINCHU_DEMO_PHONE). The only numbers Twilio may ever reach."""
        out: list[str] = []
        for raw in self.demo_phone.replace(";", ",").split(","):
            n = normalize_phone(raw)
            if len(n) >= 8 and n not in out:
                out.append(n)
        return out

    @property
    def groq_enabled(self) -> bool:
        return bool(self.groq_key)

    def integrations(self) -> dict[str, dict]:
        """Status of every external service (all free), shown on the dashboard's settings page."""
        from .ai import status as ai_status

        db = storage_info()
        return {
            "open_meteo": {"enabled": True, "label": "Open-Meteo weather", "kind": "data", "free": True},
            "met_no": {"enabled": True, "label": "MET Norway weather (automatic fallback)", "kind": "data", "free": True},
            "osm": {"enabled": True, "label": "OpenStreetMap villages & shelters", "kind": "data", "free": True},
            "esri_tiles": {"enabled": True, "label": "Esri dark basemap tiles", "kind": "data", "free": True},
            "database": {
                "enabled": True,
                "label": f"Database ({db['engine']}, {'persistent' if db['persistent'] else 'temporary: lost on restart'})",
                "kind": "data",
                "free": True,
                "persistent": db["persistent"],
                "env": "DATABASE_URL",
            },
            "groq": {
                "enabled": self.groq_enabled and ai_status.get("ok") is not False,
                "label": f"Groq AI ({self.groq_model}): officer brief, speech-to-text, Ask Minchu",
                "kind": "ai",
                "free": True,
                "env": "GROQ_API_KEY",
                "error": ai_status.get("error", ""),
            },
            "gtts": {"enabled": self.gtts_enabled, "label": "Google Translate voice (gTTS)", "kind": "ai", "free": True},
            "telegram": {
                "enabled": self.telegram_enabled,
                "label": "Telegram bot",
                "kind": "channel",
                "free": True,
                "env": "TELEGRAM_BOT_TOKEN",
            },
            "twilio": {
                "enabled": self.twilio_enabled and bool(self.demo_phones),
                "label": "Twilio trial (optional, demo calls only)",
                "kind": "channel",
                "free": False,
                "trial": True,
                "env": "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER / MINCHU_DEMO_PHONE",
                "demo_numbers": len(self.demo_phones),
                "webhooks": bool(self.public_base_url),
            },
            "expo_push": {"enabled": True, "label": "Expo push (Mitra app)", "kind": "channel", "free": True},
            "webpush": {
                "enabled": importlib.util.find_spec("pywebpush") is not None,
                "label": "Web Push (browser notifications)",
                "kind": "channel",
                "free": True,
                "env": "VAPID_PRIVATE_KEY (optional)",
            },
            "mqtt": {
                "enabled": self.mqtt_enabled,
                "label": f"MQTT beacons ({self.mqtt_host})",
                "kind": "channel",
                "free": True,
                "env": "MQTT_ENABLED",
            },
        }


def storage_info() -> dict:
    """Which database is in use and whether it survives a restart (SQLite on a free host does not)."""
    from .db import engine

    name = engine.dialect.name
    return {"engine": name, "persistent": name != "sqlite"}


settings = Settings()
