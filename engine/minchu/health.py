"""Live checks of every external service Minchu uses.

Each check really talks to the service and reports ok / failed / not configured
with latency, so the team can confirm everything is reachable before a demo:

    GET /api/integrations/check        (also a button on the web Integrations page)
    python -m scripts.check_services   (CLI)
"""

from __future__ import annotations

import asyncio
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Awaitable, Callable

import httpx

from . import ai
from .config import settings

UA = {"User-Agent": "minchu-healthcheck/1.0"}
Check = dict[str, Any]


def _result(key: str, label: str, ok: bool | None, ms: float, detail: str, kind: str, needs_key: bool = False) -> Check:
    return {"key": key, "label": label, "ok": ok, "ms": round(ms), "detail": detail, "kind": kind, "needs_key": needs_key}


async def _timed(fn: Callable[[], Awaitable[tuple[bool | None, str]]]) -> tuple[bool | None, str, float]:
    t = time.perf_counter()
    try:
        ok, detail = await asyncio.wait_for(fn(), timeout=25)
    except asyncio.TimeoutError:
        ok, detail = False, "timed out"
    except Exception as exc:  # report, never raise
        ok, detail = False, f"{exc.__class__.__name__}: {str(exc)[:160]}"
    return ok, detail, (time.perf_counter() - t) * 1000


async def check_open_meteo() -> tuple[bool | None, str]:
    async with httpx.AsyncClient(timeout=15, headers=UA) as c:
        r = await c.get(
            "https://api.open-meteo.com/v1/forecast",
            params={"latitude": 16.2, "longitude": 77.35, "current": "temperature_2m,weather_code,cape", "timezone": "Asia/Kolkata"},
        )
        r.raise_for_status()
        cur = r.json()["current"]
        return True, f"Raichur now {cur['temperature_2m']}°C, weather code {cur['weather_code']}, CAPE {cur['cape']}"


async def check_met_no() -> tuple[bool | None, str]:
    """MET Norway: the free fallback weather feed used when Open-Meteo refuses us."""
    from .weather import METNO, METNO_UA, parse_metno

    async with httpx.AsyncClient(timeout=15, headers=METNO_UA) as c:
        r = await c.get(METNO, params={"lat": "16.2000", "lon": "77.3500"})
        r.raise_for_status()
        obs = parse_metno(r.json())
        if not obs:
            return False, "unexpected response shape"
        return True, f"Raichur now {obs['temp_c']}°C, symbol {obs['symbol_1h']} (fallback feed; no CAPE data)"


async def check_overpass() -> tuple[bool | None, str]:
    async with httpx.AsyncClient(timeout=15, headers=UA) as c:
        for url in ("https://maps.mail.ru/osm/tools/overpass/api/status", "https://overpass-api.de/api/status", "https://overpass.kumi.systems/api/status"):
            try:
                r = await c.get(url)
                if r.status_code == 200 and "Connected as" in r.text:
                    return True, f"{url.split('/')[2]} up (only needed to rebuild the bundled village data)"
            except httpx.HTTPError:
                continue
    return False, "all Overpass mirrors busy (village data is already bundled, so the app is unaffected)"


async def _tile(url: str) -> tuple[bool | None, str]:
    async with httpx.AsyncClient(timeout=15, headers=UA) as c:
        r = await c.get(url)
        ok = r.status_code == 200 and r.headers.get("content-type", "").startswith("image/") and len(r.content) > 500
        return ok, f"HTTP {r.status_code}, {len(r.content)} bytes"


async def check_esri_tiles() -> tuple[bool | None, str]:
    return await _tile("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/9/229/365")


async def check_osm_tiles() -> tuple[bool | None, str]:
    return await _tile("https://tile.openstreetmap.org/9/365/229.png")


async def check_gtts() -> tuple[bool | None, str]:
    from gtts import gTTS

    def run() -> int:
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "t.mp3"
            gTTS(text="ಮಿಂಚು ಪರೀಕ್ಷೆ", lang="kn").save(str(p))
            return p.stat().st_size

    size = await asyncio.to_thread(run)
    return size > 1000, f"Kannada speech generated ({size} bytes)"


async def check_expo_push() -> tuple[bool | None, str]:
    # A fake token: the service must answer and reject it per-ticket. That proves
    # the endpoint is reachable and our payload format is accepted.
    async with httpx.AsyncClient(timeout=15, headers={**UA, "Accept": "application/json"}) as c:
        r = await c.post(
            "https://exp.host/--/api/v2/push/send",
            json=[{"to": "ExponentPushToken[minchu-health-check-0000]", "title": "check", "body": "check", "channelId": "lightning-alerts"}],
        )
        if r.status_code == 200:
            data = r.json().get("data", [{}])
            ticket = data[0] if isinstance(data, list) and data else data
            return True, f"reachable, fake token rejected as expected ({ticket.get('details', {}).get('error') or ticket.get('status')})"
        if r.status_code == 400 and "PUSH_TOO_MANY" not in r.text:
            return True, "reachable (fake token rejected at validation, as expected)"
        return False, f"HTTP {r.status_code}: {r.text[:120]}"


async def check_mqtt() -> tuple[bool | None, str]:
    import paho.mqtt.client as mqtt

    topic = f"{settings.mqtt_prefix}/healthcheck/{uuid.uuid4().hex[:8]}"
    got = threading.Event()
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"minchu-check-{uuid.uuid4().hex[:6]}")

    def on_connect(c, userdata, flags, rc, props=None):  # noqa: ANN001
        c.subscribe(topic, qos=1)

    def on_subscribe(c, userdata, mid, rc, props=None):  # noqa: ANN001
        c.publish(topic, '{"level":"check"}', qos=1)

    def on_message(c, userdata, msg):  # noqa: ANN001
        got.set()

    client.on_connect, client.on_subscribe, client.on_message = on_connect, on_subscribe, on_message

    def run() -> bool:
        from .channels.mqtt import broker_address

        client.connect(broker_address(settings.mqtt_host, settings.mqtt_port), settings.mqtt_port, keepalive=15)
        client.loop_start()
        ok = got.wait(12)
        client.loop_stop()
        client.disconnect()
        return ok

    ok = await asyncio.to_thread(run)
    note = "" if settings.mqtt_enabled else " (engine publishing is off; set MQTT_ENABLED=1)"
    return ok, (f"publish→subscribe round trip on {settings.mqtt_host}" if ok else "no message echoed back") + note


async def check_telegram() -> tuple[bool | None, str]:
    async with httpx.AsyncClient(timeout=15, headers=UA) as c:
        if settings.telegram_enabled:
            r = await c.get(f"https://api.telegram.org/bot{settings.telegram_token}/getMe")
            j = r.json()
            return bool(j.get("ok")), f"bot @{j['result']['username']}" if j.get("ok") else j.get("description", "rejected")
        r = await c.get("https://api.telegram.org/bot0:invalid/getMe")
        return None, f"API reachable (HTTP {r.status_code}); set TELEGRAM_BOT_TOKEN to switch the bot on"


async def check_twilio() -> tuple[bool | None, str]:
    if not (settings.twilio_sid and settings.twilio_token):
        return None, "not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN)"
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_sid}.json", auth=(settings.twilio_sid, settings.twilio_token))
        if r.status_code != 200:
            return False, f"HTTP {r.status_code}: credentials rejected"
        acct = r.json()
        hooks = "webhooks ON" if settings.public_base_url else "set PUBLIC_BASE_URL for keypress capture"
        return True, f"account {acct.get('friendly_name')} ({acct.get('type')}, {acct.get('status')}); {hooks}"


async def check_sarvam() -> tuple[bool | None, str]:
    if not settings.sarvam_enabled:
        return None, "not configured (SARVAM_API_KEY); gTTS is used instead"
    from .tts import _sarvam

    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "s.wav"
        ok = await _sarvam("ಮಿಂಚು ಪರೀಕ್ಷೆ", "kn", p)
        return ok, f"Kannada voice generated ({p.stat().st_size if p.exists() else 0} bytes)"


async def check_claude() -> tuple[bool | None, str]:
    if not settings.claude_enabled:
        return None, "not configured (ANTHROPIC_API_KEY); safety templates are used"
    await ai.verify()
    if ai.status["ok"]:
        return True, f"{settings.claude_model} available to this key"
    return (False if ai.status["ok"] is False else None), ai.status["error"]


CHECKS: list[tuple[str, str, str, bool, Callable[[], Awaitable[tuple[bool | None, str]]]]] = [
    ("open_meteo", "Open-Meteo weather", "free", False, check_open_meteo),
    ("met_no", "MET Norway weather (fallback)", "free", False, check_met_no),
    ("esri_tiles", "Esri dark basemap tiles", "free", False, check_esri_tiles),
    ("osm_tiles", "OpenStreetMap tiles (fallback)", "free", False, check_osm_tiles),
    ("overpass", "OSM Overpass (data build)", "free", False, check_overpass),
    ("gtts", "Google Translate TTS (Kannada)", "free", False, check_gtts),
    ("expo_push", "Expo push service", "free", False, check_expo_push),
    ("mqtt", "HiveMQ public MQTT broker", "free", False, check_mqtt),
    ("telegram", "Telegram Bot API", "free", True, check_telegram),
    ("twilio", "Twilio voice / SMS / WhatsApp", "trial", True, check_twilio),
    ("sarvam", "Sarvam AI voice", "free credits", True, check_sarvam),
    ("claude", "Claude API", "paid", True, check_claude),
]


async def run_all() -> list[Check]:
    # Import heavy libraries first so a slow first import doesn't inflate the timings.
    def warm() -> None:
        import anthropic  # noqa: F401
        import gtts  # noqa: F401
        import paho.mqtt.client  # noqa: F401

    await asyncio.to_thread(warm)
    ai._get_client() if settings.claude_enabled else None

    async def one(key, label, kind, needs_key, fn):  # noqa: ANN001
        ok, detail, ms = await _timed(fn)
        return _result(key, label, ok, ms, detail, kind, needs_key)

    return list(await asyncio.gather(*(one(*c) for c in CHECKS)))
