"""Web Push: a free alert channel that reaches a phone through the browser (Chrome on Android, an installed
PWA, desktop browsers) with no app and no Telegram.

How it fits together
- The website registers a service worker, asks permission, subscribes with this server's VAPID public key and
  POSTs the subscription to /api/webpush/subscribe. A subscription is (endpoint URL at the browser vendor's push
  service, p256dh public key, auth secret). Endpoints and keys are secrets: they are never returned by any GET.
- A person with the "webpush" channel gets a ("webpush","webpush") route; `deliver()` encrypts the alert
  (RFC 8291, aes128gcm) and posts it to each of their subscriptions via pywebpush, signed with VAPID (RFC 8292).
- Honesty rule (the same as the app channel): a delivery is "delivered" only if a push service answered 2xx.
  If none did, the delivery is "failed" and escalated, so that person goes to the top of the volunteer's
  check-on list. A 404/410 means the subscription is gone: it is deleted.
- One-tap answers: the notification carries "I'm safe" and "Need help" buttons. The service worker has no sign-in
  token, so every payload carries a per-delivery respond token, "<expiry>.<hmac>", valid for that single delivery
  for 12 hours, accepted only on POST /api/deliveries/{id}/respond (header X-Minchu-Respond).

VAPID keys: VAPID_PRIVATE_KEY (PEM, or base64url of the raw 32-byte key, or base64 DER) if set; otherwise one P-256
key is generated on first use and stored in the database (table `kv`), so it survives restarts on Postgres. On an
ephemeral SQLite file it is lost on restart and existing subscriptions stop working: use a persistent DATABASE_URL.
The respond-token secret is derived from the same private key (HMAC), never from the admin token.

Nothing here logs keys, endpoints or tokens.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import importlib.util
import json
import logging
import threading
import time
from datetime import datetime
from typing import Any
from urllib.parse import urlparse

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from . import messages
from .config import settings
from .db import Delivery, KeyValue, Person, PushSubscription, session_scope

log = logging.getLogger("minchu.webpush")

MAX_SUBSCRIPTIONS = 5  # per person; the oldest is dropped
MAX_ENDPOINT = 600
RESPOND_TTL_S = 12 * 3600
MAX_PAYLOAD_BYTES = 3000
_KV_KEY = "vapid_private_pem"

# Browser vendors' push services. Subscriptions are supplied by clients and the server POSTs to them, so only these
# hosts are accepted (otherwise a subscription could aim the server at any URL).
PUSH_HOST_SUFFIXES = (
    ".googleapis.com",  # Chrome, Edge, Brave, Opera, Samsung Internet: fcm.googleapis.com
    ".push.services.mozilla.com",  # Firefox
    ".push.apple.com",  # Safari / iOS home-screen web apps: web.push.apple.com
    ".notify.windows.com",  # legacy Edge / WNS
)
PUSH_HOSTS = ("push.services.mozilla.com",)

BUTTONS = {
    "safe": {"kn": "ನಾನು ಸುರಕ್ಷಿತ", "hi": "मैं सुरक्षित हूँ", "te": "నేను సురక్షితం", "en": "I'm safe"},
    "help": {"kn": "ಸಹಾಯ ಬೇಕು", "hi": "मदद चाहिए", "te": "సహాయం కావాలి", "en": "Need help"},
}
TEST_BODY = {
    "kn": "ಈ ಫೋನ್‌ನಲ್ಲಿ ಮಿಂಚು ಅಧಿಸೂಚನೆಗಳು ಕೆಲಸ ಮಾಡುತ್ತಿವೆ.",
    "hi": "इस फ़ोन पर मिंचु सूचनाएँ काम कर रही हैं।",
    "te": "ఈ ఫోన్‌లో మించు నోటిఫికేషన్లు పనిచేస్తున్నాయి.",
    "en": "Minchu notifications are working on this phone.",
}
TITLES = {"watch": "🟠 Lightning watch", "warning": "⚡ Lightning warning", "danger": "🔴 Lightning DANGER", "all_clear": "🟢 All clear"}
# level -> (ttl seconds, urgency)
DELIVERY_POLICY = {"danger": (600, "high"), "warning": (600, "high"), "watch": (900, "normal"), "all_clear": (3600, "low")}


def available() -> bool:
    """Is the pywebpush library installed?"""
    return importlib.util.find_spec("pywebpush") is not None


# ----------------------------------------------------------------------------------------------- VAPID key
_lock = threading.Lock()
_cached: tuple[ec.EllipticCurvePrivateKey, str] | None = None  # (key, source: "env" | "database")


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _b64url_decode(text: str) -> bytes:
    text = text.strip().replace("\n", "")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def load_private_key(value: str) -> ec.EllipticCurvePrivateKey:
    """PEM text (a literal backslash-n from a one-line env var is fine), base64url raw 32-byte key, or base64 DER."""
    v = value.strip().replace("\\n", "\n")
    try:
        if "BEGIN" in v:
            key = serialization.load_pem_private_key(v.encode(), password=None)
        else:
            raw = _b64url_decode(v)
            if len(raw) == 32:
                key = ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
            else:
                key = serialization.load_der_private_key(raw, password=None)
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"VAPID_PRIVATE_KEY is not a valid P-256 key ({type(exc).__name__}); use a PEM or a base64url raw key") from None
    if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
        raise RuntimeError("VAPID_PRIVATE_KEY must be a P-256 (prime256v1) EC key")
    return key


def _generate_pem() -> str:
    key = ec.generate_private_key(ec.SECP256R1())
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()


def _from_database() -> ec.EllipticCurvePrivateKey:
    """Read the stored key, or create it once. Two engines booting together both end up with the same key."""
    with session_scope() as s:
        row = s.get(KeyValue, _KV_KEY)
        if row is not None:
            return load_private_key(row.value)
    pem = _generate_pem()
    try:
        with session_scope() as s:
            s.add(KeyValue(key=_KV_KEY, value=pem))
    except IntegrityError:
        pass  # another instance won the race
    with session_scope() as s:
        row = s.get(KeyValue, _KV_KEY)
        return load_private_key(row.value)


def _key_and_source() -> tuple[ec.EllipticCurvePrivateKey, str]:
    global _cached
    with _lock:
        if _cached is None:
            if settings.vapid_private_key.strip():
                _cached = (load_private_key(settings.vapid_private_key), "env")
            else:
                _cached = (_from_database(), "database")
        return _cached


def reset_cache() -> None:
    """Forget the in-memory key (tests; the stored key is untouched)."""
    global _cached
    with _lock:
        _cached = None


def key_source() -> str:
    return _key_and_source()[1]


def public_key() -> str:
    """The applicationServerKey the browser needs: the uncompressed P-256 point, base64url without padding."""
    pub = _key_and_source()[0].public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return _b64url(pub)


def _vapid():
    from py_vapid import Vapid

    # py_vapid's strict check refuses an https contact URL that has a path; RFC 8292 allows it (we use the repository URL)
    return Vapid(_key_and_source()[0], conf={"no-strict": True})


# ----------------------------------------------------------------------------------------------- respond tokens
def _secret() -> bytes:
    scalar = _key_and_source()[0].private_numbers().private_value.to_bytes(32, "big")
    return hmac.new(scalar, b"minchu-respond-token-v1", hashlib.sha256).digest()


def _mac(delivery_id: int, expires: int) -> str:
    return hmac.new(_secret(), f"respond:{delivery_id}:{expires}".encode(), hashlib.sha256).hexdigest()


def mint_respond_token(delivery_id: int, now: float | None = None, ttl: int = RESPOND_TTL_S) -> str:
    expires = int((time.time() if now is None else now) + ttl)
    return f"{expires}.{_mac(delivery_id, expires)}"


def verify_respond_token(delivery_id: int, token: str | None, now: float | None = None) -> bool:
    """True only for an unexpired token minted for exactly this delivery. Constant-time comparison."""
    if not token or "." not in token or len(token) > 200:
        return False
    exp_text, _, mac = token.partition(".")
    if not exp_text.isdigit():
        return False
    expires = int(exp_text)
    if expires < (time.time() if now is None else now):
        return False
    return hmac.compare_digest(mac.encode(), _mac(delivery_id, expires).encode())


# ----------------------------------------------------------------------------------------------- subscriptions
def endpoint_allowed(endpoint: str) -> bool:
    """https only, a known browser push service, a sane length. Everything else is refused."""
    if not endpoint or len(endpoint) > MAX_ENDPOINT:
        return False
    try:
        u = urlparse(endpoint)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not host or u.username or u.password:
        return False
    return host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES)


def keys_valid(p256dh: str, auth: str) -> bool:
    """The browser's public key is a 65-byte uncompressed P-256 point and the auth secret is 16 bytes."""
    try:
        pub, sec = _b64url_decode(p256dh), _b64url_decode(auth)
    except Exception:  # noqa: BLE001
        return False
    return len(pub) == 65 and pub[0] == 4 and len(sec) == 16


def _set_channel(person: Person, on: bool) -> None:
    chans = [c for c in person.channel_list if c != "webpush"]
    if on:
        chans.append("webpush")
    person.channels = ",".join(chans)


def count(person_id: int) -> int:
    with session_scope() as s:
        return int(s.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.person_id == person_id)) or 0)


def total_subscriptions() -> int:
    with session_scope() as s:
        return int(s.scalar(select(func.count()).select_from(PushSubscription)) or 0)


def subscribe(person_id: int, endpoint: str, p256dh: str, auth_secret: str, user_agent: str = "") -> int:
    """Store (or refresh) a browser subscription for a person; returns how many they now have. Idempotent per endpoint;
    a browser that switches to a different person is moved to that person."""
    now = datetime.utcnow()
    with session_scope() as s:
        person = s.get(Person, person_id)
        if person is None:
            raise LookupError("person not found")
        row = s.scalar(select(PushSubscription).where(PushSubscription.endpoint == endpoint))
        if row is not None and row.person_id != person_id:
            previous = s.get(Person, row.person_id)
            row.person_id = person_id
            s.flush()
            if previous is not None and not s.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.person_id == previous.id)):
                _set_channel(previous, False)
        if row is None:
            s.add(PushSubscription(person_id=person_id, endpoint=endpoint, p256dh=p256dh, auth=auth_secret, user_agent=(user_agent or "")[:200], created_at=now, fail_count=0))
        else:
            row.p256dh, row.auth, row.user_agent, row.fail_count = p256dh, auth_secret, (user_agent or "")[:200], 0
        s.flush()
        rows = list(s.scalars(select(PushSubscription).where(PushSubscription.person_id == person_id).order_by(PushSubscription.id)))
        for old in rows[: max(0, len(rows) - MAX_SUBSCRIPTIONS)]:
            s.delete(old)
        s.flush()
        _set_channel(person, True)
        return min(len(rows), MAX_SUBSCRIPTIONS)


def unsubscribe(person_id: int, endpoint: str) -> int:
    with session_scope() as s:
        s.execute(delete(PushSubscription).where(PushSubscription.person_id == person_id, PushSubscription.endpoint == endpoint))
        s.flush()
        left = int(s.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.person_id == person_id)) or 0)
        person = s.get(Person, person_id)
        if person is not None and left == 0:
            _set_channel(person, False)
        return left


def _load(person_id: int) -> list[dict[str, Any]]:
    with session_scope() as s:
        rows = s.scalars(select(PushSubscription).where(PushSubscription.person_id == person_id).order_by(PushSubscription.id))
        return [{"id": r.id, "endpoint": r.endpoint, "p256dh": r.p256dh, "auth": r.auth} for r in rows]


def _apply_results(person_id: int, subs: list[dict[str, Any]], statuses: list[int]) -> int:
    """Record what the push services answered: ok -> stamp it, 404/410 -> delete, anything else -> count a failure.
    Returns how many subscriptions the person has left (and drops the channel when there are none)."""
    now = datetime.utcnow()
    with session_scope() as s:
        for sub, status in zip(subs, statuses):
            row = s.get(PushSubscription, sub["id"])
            if row is None:
                continue
            if 200 <= status < 300:
                row.last_ok_at, row.fail_count = now, 0
            elif status in (404, 410):
                s.delete(row)
            else:
                row.fail_count = (row.fail_count or 0) + 1
        s.flush()
        left = int(s.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.person_id == person_id)) or 0)
        person = s.get(Person, person_id)
        if person is not None and left == 0 and "webpush" in person.channel_list:
            _set_channel(person, False)
        return left


# ----------------------------------------------------------------------------------------------- sending
def _send_blocking(sub: dict[str, Any], data: str, ttl: int, urgency: str, topic: str | None = None) -> int:
    """One encrypted, VAPID-signed push. Returns the push service's HTTP status, or 0 if it could not be reached.
    Blocking (requests): always call through asyncio.to_thread."""
    from pywebpush import WebPushException, webpush

    headers = {"Urgency": urgency}
    if topic:
        headers["Topic"] = topic
    try:
        resp = webpush(
            subscription_info={"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
            data=data,
            vapid_private_key=_vapid(),
            vapid_claims={"sub": settings.vapid_subject},  # a fresh dict each call: pywebpush adds aud/exp to it
            ttl=ttl,
            headers=headers,
            timeout=10,
        )
        return int(resp.status_code)
    except WebPushException as exc:
        response = getattr(exc, "response", None)
        return int(response.status_code) if response is not None else 0
    except Exception as exc:  # noqa: BLE001 - network errors, bad key material: never raise into the alert path
        log.warning("web push could not be sent (%s)", type(exc).__name__)
        return 0


def _clip_body(payload: dict[str, Any]) -> str:
    """Serialise, shrinking the body until the whole payload fits comfortably under the 4 KB push limit."""
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    while len(data.encode()) > MAX_PAYLOAD_BYTES and len(payload["body"]) > 40:
        payload["body"] = payload["body"][: max(40, len(payload["body"]) - 40)].rstrip() + "…"
        data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return data


def build_payload(
    *, delivery_id: int | None, kind: str, level: str, text: str, lang: str, village_id: int, village: str, drill: bool, respond_base: str | None
) -> dict[str, Any]:
    """The notification the service worker shows. `respond_*` are only present for a real delivery (not a test)."""
    lang = lang if lang in BUTTONS["safe"] else "en"
    title = TITLES.get(level, "Minchu") + (f" · {village}" if village else "")
    if drill:
        title = "DRILL · " + title
    payload: dict[str, Any] = {
        "title": title,
        "body": text[:300],
        "tag": f"minchu-village-{village_id}",
        "level": level,
        "kind": kind,
        "delivery_id": delivery_id,
        "village_id": village_id,
        "lang": lang,
        "drill": bool(drill),
        "url": f"/clock/?village={village_id}",
        "actions": [{"action": "safe", "title": BUTTONS["safe"][lang]}, {"action": "help", "title": BUTTONS["help"][lang]}] if delivery_id else [],
        "respond_url": None,
        "respond_token": None,
    }
    if delivery_id:
        path = f"/api/deliveries/{delivery_id}/respond"
        payload["respond_url"] = f"{respond_base}{path}" if respond_base else path
        payload["respond_token"] = mint_respond_token(delivery_id)
    return payload


async def _send_all(subs: list[dict[str, Any]], data: str, ttl: int, urgency: str, topic: str | None) -> list[int]:
    return list(await asyncio.gather(*(asyncio.to_thread(_send_blocking, s, data, ttl, urgency, topic) for s in subs)))


def _failure_text(statuses: list[int], had_subscriptions: bool) -> str:
    if not had_subscriptions:
        return "no web push subscription: ask them to turn on alerts in the browser again"
    if any(s in (404, 410) for s in statuses) and all(s in (404, 410) for s in statuses):
        return "web push subscription expired and was removed: ask them to turn on alerts in the browser again"
    codes = sorted({s for s in statuses if s not in (404, 410)})
    return "web push not accepted by the push service (" + ", ".join(f"HTTP {c}" if c else "no connection" for c in codes) + ")"


async def deliver(core: Any, did: int, info: dict[str, Any], village: dict[str, Any]) -> None:
    """Dispatch one webpush delivery (called from Core.dispatch). Never raises."""
    pid = info["person_id"]
    try:
        subs = await asyncio.to_thread(_load, pid)
        statuses: list[int] = []
        if subs:
            level = info["level"]
            ttl, urgency = DELIVERY_POLICY.get(level, (600, "normal"))
            payload = build_payload(
                delivery_id=did,
                kind=info["kind"],
                level=level,
                text=info["text"],
                lang=info["lang"],
                village_id=info["village_id"],
                village=(village.get("name_kn") if info["lang"] == "kn" and village.get("name_kn") else village.get("name")) or "",
                drill=core.mode == "sim",
                respond_base=settings.public_base_url or None,
            )
            statuses = await _send_all(subs, _clip_body(payload), ttl, urgency, f"minchu-v{info['village_id']}")
            await asyncio.to_thread(_apply_results, pid, subs, statuses)
        if any(200 <= s < 300 for s in statuses):
            core.update_delivery(did, "delivered")
            return
        error = _failure_text(statuses, bool(subs))
    except Exception as exc:  # noqa: BLE001
        log.warning("web push delivery %s failed (%s)", did, type(exc).__name__)
        error = "web push failed unexpectedly"
    # nobody received this: say so, and send the person to the top of the volunteer's check-on list
    with session_scope() as s:
        d = s.get(Delivery, did)
        if d is not None:
            d.escalated = True
    core.update_delivery(did, "failed", error=error)


async def send_test(person_id: int, lang: str) -> tuple[int, int]:
    """A clearly labelled test notification to this person's browsers. Returns (sent, failed)."""
    subs = await asyncio.to_thread(_load, person_id)
    if not subs:
        return 0, 0
    lang = lang if lang in TEST_BODY else "en"
    payload = build_payload(
        delivery_id=None,
        kind="test",
        level="test",
        text=messages.test_text(TEST_BODY[lang], lang),
        lang=lang,
        village_id=0,
        village="",
        drill=False,
        respond_base=None,
    )
    payload["title"] = "⚡ Minchu · test"
    payload["tag"] = "minchu-test"
    payload["url"] = "/clock/"
    statuses = await _send_all(subs, _clip_body(payload), 300, "normal", None)
    await asyncio.to_thread(_apply_results, person_id, subs, statuses)
    sent = sum(1 for s in statuses if 200 <= s < 300)
    return sent, len(statuses) - sent


def status_summary() -> dict[str, Any]:
    """For the health check: never contains keys or endpoints."""
    return {"source": key_source(), "subscriptions": total_subscriptions()}
