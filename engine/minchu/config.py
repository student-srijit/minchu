"""Runtime configuration, read from environment variables (and an optional .env file).

Every external service is optional. With no keys at all Minchu runs fully in
simulation: storms are simulated, calls ring the in-browser phone simulator,
and synthetic villagers answer. Each key you add switches one channel to real.
"""

from __future__ import annotations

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

    # Demo person (the "judge's phone"): a real number gets real Twilio calls.
    demo_phone: str = field(default_factory=lambda: os.environ.get("MINCHU_DEMO_PHONE", ""))
    demo_language: str = field(default_factory=lambda: os.environ.get("MINCHU_DEMO_LANGUAGE", "kn"))

    # Twilio (voice IVR, SMS, WhatsApp sandbox)
    twilio_sid: str = field(default_factory=lambda: os.environ.get("TWILIO_ACCOUNT_SID", ""))
    twilio_token: str = field(default_factory=lambda: os.environ.get("TWILIO_AUTH_TOKEN", ""))
    twilio_from: str = field(default_factory=lambda: os.environ.get("TWILIO_FROM_NUMBER", ""))
    twilio_whatsapp_from: str = field(
        default_factory=lambda: os.environ.get("TWILIO_WHATSAPP_FROM", "")
    )
    twilio_validate: bool = field(default_factory=lambda: _bool("TWILIO_VALIDATE_SIGNATURE", True))

    # Telegram bot (free) - alerts with voice note + "I'm safe" button
    telegram_token: str = field(default_factory=lambda: os.environ.get("TELEGRAM_BOT_TOKEN", ""))

    # Sarvam AI (Indian-language TTS / STT)
    sarvam_key: str = field(default_factory=lambda: os.environ.get("SARVAM_API_KEY", ""))
    sarvam_tts_model: str = field(
        default_factory=lambda: os.environ.get("SARVAM_TTS_MODEL", "bulbul:v2")
    )
    sarvam_speaker: str = field(default_factory=lambda: os.environ.get("SARVAM_SPEAKER", "anushka"))
    sarvam_stt_model: str = field(
        default_factory=lambda: os.environ.get("SARVAM_STT_MODEL", "saarika:v2.5")
    )
    gtts_enabled: bool = field(default_factory=lambda: _bool("MINCHU_GTTS", True))

    # Claude (alert personalisation, situation briefs, post-storm reports)
    anthropic_key: str = field(default_factory=lambda: os.environ.get("ANTHROPIC_API_KEY", ""))
    claude_model: str = field(
        default_factory=lambda: os.environ.get("MINCHU_CLAUDE_MODEL", "claude-opus-5-5")
    )
    ai_messages: bool = field(default_factory=lambda: _bool("MINCHU_AI_MESSAGES", True))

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
    def twilio_enabled(self) -> bool:
        return bool(self.twilio_sid and self.twilio_token and self.twilio_from)

    @property
    def whatsapp_enabled(self) -> bool:
        return bool(self.twilio_sid and self.twilio_token and self.twilio_whatsapp_from)

    @property
    def telegram_enabled(self) -> bool:
        return bool(self.telegram_token)

    @property
    def sarvam_enabled(self) -> bool:
        return bool(self.sarvam_key)

    @property
    def claude_enabled(self) -> bool:
        return bool(self.anthropic_key)

    def integrations(self) -> dict[str, dict]:
        """Status of every external service, shown on the dashboard's settings page."""
        from .ai import status as ai_status

        return {
            "open_meteo": {"enabled": True, "label": "Open-Meteo weather", "kind": "data"},
            "met_no": {"enabled": True, "label": "MET Norway weather (automatic fallback)", "kind": "data"},
            "osm": {"enabled": True, "label": "OpenStreetMap villages & shelters", "kind": "data"},
            "claude": {
                "enabled": self.claude_enabled and ai_status.get("ok") is not False,
                "label": f"Claude ({self.claude_model})",
                "kind": "ai",
                "env": "ANTHROPIC_API_KEY",
                "error": ai_status.get("error", ""),
            },
            "sarvam": {
                "enabled": self.sarvam_enabled,
                "label": "Sarvam AI Kannada voice",
                "kind": "ai",
                "env": "SARVAM_API_KEY",
            },
            "gtts": {"enabled": self.gtts_enabled, "label": "Google Translate TTS (fallback)", "kind": "ai"},
            "twilio_voice": {
                "enabled": self.twilio_enabled,
                "label": "Twilio voice calls (IVR)",
                "kind": "channel",
                "env": "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER",
                "webhooks": bool(self.public_base_url),
            },
            "twilio_sms": {"enabled": self.twilio_enabled, "label": "Twilio SMS", "kind": "channel"},
            "whatsapp": {
                "enabled": self.whatsapp_enabled,
                "label": "WhatsApp (Twilio sandbox)",
                "kind": "channel",
                "env": "TWILIO_WHATSAPP_FROM",
            },
            "telegram": {
                "enabled": self.telegram_enabled,
                "label": "Telegram bot",
                "kind": "channel",
                "env": "TELEGRAM_BOT_TOKEN",
            },
            "expo_push": {"enabled": True, "label": "Expo push (Mitra app)", "kind": "channel"},
            "mqtt": {
                "enabled": self.mqtt_enabled,
                "label": f"MQTT beacons ({self.mqtt_host})",
                "kind": "channel",
                "env": "MQTT_ENABLED",
            },
            "virtual_phone": {"enabled": True, "label": "Phone simulator", "kind": "channel"},
        }


settings = Settings()
