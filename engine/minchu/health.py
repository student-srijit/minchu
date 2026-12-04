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
from .config import settings, storage_info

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


async def check_webpush() -> tuple[bool | None, str]:
    """Web Push needs pywebpush and a VAPID key; it never contacts a push service until someone subscribes."""
    from . import db, webpush

    if not webpush.available():
        return False, "pywebpush is not installed"
    info = await asyncio.to_thread(webpush.status_summary)
    note = ""
    if info["source"] == "database" and not db.is_persistent():
        note = "; the generated key is stored in the SQLite file and is lost on restart: set DATABASE_URL (Postgres) or VAPID_PRIVATE_KEY"
    return True, f"VAPID key from {'VAPID_PRIVATE_KEY' if info['source'] == 'env' else 'the database'}; {info['subscriptions']} browser subscription(s){note}"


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


async def check_groq() -> tuple[bool | None, str]:
    """Groq (free tier): lists the models the key can use, which also proves the key is accepted."""
    if not settings.groq_enabled:
        return None, "not configured (GROQ_API_KEY): the officer brief uses a fixed summary, and Ask Minchu uses the standard safety text"
    await ai.verify()
    if ai.status["ok"]:
        return True, f"model {ai.status['model']}; speech-to-text {settings.groq_stt_model}"
    return (False if ai.status["ok"] is False else None), ai.status["error"]


async def check_twilio() -> tuple[bool | None, str]:
    """The optional Twilio trial: fetches the account with the SID and token (free, no call is placed)."""
    if not settings.twilio_enabled:
        return None, "not configured (optional; demo calls only): TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER"
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_sid}.json", auth=(settings.twilio_sid, settings.twilio_token))
    if r.status_code in (401, 403):
        return False, "Twilio rejected the SID / token"
    r.raise_for_status()
    kind = r.json().get("type", "")
    from .channels import twilio as tw

    try:
        await tw.refresh_verified()
    except Exception:  # noqa: BLE001  (the account check above already passed; the list is a bonus)
        pass
    n = len(tw.approved_numbers())
    if not n:
        return False, f"account OK ({kind or 'trial'}), but no number is approved: set MINCHU_DEMO_PHONE or verify a number under Twilio, Verified Caller IDs"
    hooks = "webhooks on" if settings.public_base_url else "no public URL: calls speak once with no keypad"
    return True, f"{kind or 'trial'} account, from {settings.twilio_from}, {n} approved number(s) (MINCHU_DEMO_PHONE plus those verified in Twilio), {hooks}"


async def check_database() -> tuple[bool | None, str]:
    """Which database is in use, and whether it survives a restart."""
    from sqlalchemy import text

    from .db import engine

    info = storage_info()
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    if info["persistent"]:
        return True, f"{info['engine']}: reachable, data survives restarts"
    return None, "sqlite: data is lost whenever a free host restarts the server; set DATABASE_URL to a free Postgres (Neon, Supabase)"


CHECKS: list[tuple[str, str, str, bool, Callable[[], Awaitable[tuple[bool | None, str]]]]] = [
    ("open_meteo", "Open-Meteo weather", "free", False, check_open_meteo),
    ("met_no", "MET Norway weather (fallback)", "free", False, check_met_no),
    ("esri_tiles", "Esri dark basemap tiles", "free", False, check_esri_tiles),
    ("osm_tiles", "OpenStreetMap tiles (fallback)", "free", False, check_osm_tiles),
    ("overpass", "OSM Overpass (data build)", "free", False, check_overpass),
    ("gtts", "Google Translate TTS (Kannada)", "free", False, check_gtts),
    ("expo_push", "Expo push service", "free", False, check_expo_push),
    ("webpush", "Web Push (browser notifications)", "free", False, check_webpush),
    ("mqtt", "HiveMQ public MQTT broker", "free", False, check_mqtt),
    ("telegram", "Telegram Bot API", "free", True, check_telegram),
    ("groq", "Groq AI (brief, speech-to-text, Ask Minchu)", "free", True, check_groq),
    ("twilio", "Twilio trial (optional, demo calls only)", "trial", True, check_twilio),
    ("database", "Database", "free", False, check_database),
]


async def run_all() -> list[Check]:
    # Import heavy libraries first so a slow first import doesn't inflate the timings.
    def warm() -> None:
        import gtts  # noqa: F401
        import paho.mqtt.client  # noqa: F401

    await asyncio.to_thread(warm)

    async def one(key, label, kind, needs_key, fn):  # noqa: ANN001
        ok, detail, ms = await _timed(fn)
        return _result(key, label, ok, ms, detail, kind, needs_key)

    results = list(await asyncio.gather(*(one(*c) for c in CHECKS)))
    return _add_status(results)


# Services only needed while rebuilding the village data: they never affect a running system.
BUILD_TIME_ONLY = {"overpass"}


def _add_status(results: list[Check]) -> list[Check]:
    """status: ok | degraded | failed | off | build. 'degraded' = this service is down but its free backup works,
    so nothing the people see is affected; 'build' = only used when rebuilding data, never counted in the headline."""
    by = {r["key"]: r for r in results}
    for r in results:
        r["status"] = "ok" if r["ok"] is True else ("off" if r["ok"] is None else "failed")
    om, met = by.get("open_meteo"), by.get("met_no")
    if om and met and om["ok"] is False and met["ok"] is True:
        om["status"] = "degraded"
        om["detail"] = "Open-Meteo refuses this shared server (HTTP 429), so the MET Norway backup is used automatically. Alerts and forecasts keep working; storm-energy (CAPE) data is missing. " + om["detail"][:90]
    for k in BUILD_TIME_ONLY:
        if k in by:
            by[k]["status"] = "build"
            by[k]["detail"] = "Only used when rebuilding the village data (already bundled), so it never affects a running system. " + by[k]["detail"][:100]
    return results
