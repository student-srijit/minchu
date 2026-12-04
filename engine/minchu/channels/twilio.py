"""OPTIONAL Twilio *trial* demo call (voice + a TwiML reply). Not part of the free default: Minchu runs without it.

It exists so that, at a demo, ONE verified phone (the operator's own) can ring in Kannada and press 1 to confirm.
Plain HTTPS, no SDK; the request validator implements Twilio's documented HMAC-SHA1 signature scheme.

SAFETY: this module can only ever reach numbers listed in MINCHU_DEMO_PHONE. The check is in `_post`, the single
function that talks to Twilio's REST API, so no caller (voice, SMS, anything added later) can bypass it. A real
villager's number is never dialled, even if their record somehow asks for a call.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
from xml.sax.saxutils import escape

import httpx

from ..config import normalize_phone, settings

API = "https://api.twilio.com/2010-04-01/Accounts/{sid}"
VOICES = {
    "kn": ("kn-IN", "Google.kn-IN-Standard-A"),
    "hi": ("hi-IN", "Google.hi-IN-Standard-A"),
    "te": ("te-IN", "Google.te-IN-Standard-A"),
    "en": ("en-IN", "Google.en-IN-Standard-A"),
}


class TwilioError(RuntimeError):
    pass


class NotApprovedNumber(TwilioError):
    """The number is neither in MINCHU_DEMO_PHONE nor verified in Twilio, so nothing was sent."""


# Numbers verified in the Twilio console (Verified Caller IDs). A trial account can call exactly these, so they are approved
# too: verify a new phone in Twilio and it is covered within ten minutes, with no setting to edit.
_verified: set[str] = set()


def verified() -> set[str]:
    return set(_verified)


def approved_numbers() -> set[str]:
    return set(settings.demo_phones) | _verified


def is_approved(number: str) -> bool:
    """Is `number` an approved number: in MINCHU_DEMO_PHONE, or verified in the Twilio console?"""
    n = normalize_phone((number or "").replace("whatsapp:", ""))
    return bool(n) and (n in settings.demo_phones or n in _verified)


async def refresh_verified() -> int:
    """Ask Twilio which numbers this trial account has verified (free). Returns how many."""
    if not settings.twilio_enabled:
        _verified.clear()
        return 0
    url = API.format(sid=settings.twilio_sid) + "/OutgoingCallerIds.json"
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(url, params={"PageSize": 100}, auth=_auth())
    if r.status_code >= 300:
        raise TwilioError(f"Twilio {r.status_code} while listing verified numbers")
    found = {normalize_phone(x.get("phone_number", "")) for x in r.json().get("outgoing_caller_ids", [])}
    _verified.clear()
    _verified.update(n for n in found if n)
    return len(_verified)


def _auth() -> tuple[str, str]:
    return settings.twilio_sid, settings.twilio_token


async def _post(path: str, data: dict) -> dict:
    """The ONLY place that calls Twilio. Refuses any recipient that is not an approved demo number."""
    if not is_approved(data.get("To", "")):
        raise NotApprovedNumber("not an approved demo number")
    url = API.format(sid=settings.twilio_sid) + path
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(url, data=data, auth=_auth())
    if r.status_code >= 300:
        try:
            detail = r.json().get("message", r.text)
        except ValueError:
            detail = r.text
        raise TwilioError(f"Twilio {r.status_code}: {detail}")
    return r.json()


def _say(text: str, lang: str) -> str:
    code, voice = VOICES.get(lang, VOICES["en"])
    return f'<Say language="{code}" voice="{voice}">{escape(text)}</Say>'


def speak(text: str, lang: str, audio_url: str | None) -> str:
    """<Play> generated audio when we have it, else Twilio's own TTS."""
    if audio_url:
        return f"<Play>{escape(audio_url)}</Play>"
    return _say(text, lang)


def alert_twiml(text: str, lang: str, audio_url: str | None, gather_action: str | None, repeat_url: str | None) -> str:
    body = speak(text, lang, audio_url)
    if gather_action:
        inner = f'<Gather numDigits="1" timeout="8" action="{escape(gather_action)}" method="POST">{body}</Gather>'
        tail = f'<Redirect method="POST">{escape(repeat_url)}</Redirect>' if repeat_url else ""
        return f'<?xml version="1.0" encoding="UTF-8"?><Response>{inner}{tail}</Response>'
    return f'<?xml version="1.0" encoding="UTF-8"?><Response>{body}{body}</Response>'


def say_twiml(text: str, lang: str, audio_url: str | None = None, hangup: bool = True) -> str:
    end = "<Hangup/>" if hangup else ""
    return f'<?xml version="1.0" encoding="UTF-8"?><Response>{speak(text, lang, audio_url)}{end}</Response>'


async def create_call(to: str, *, url: str | None = None, twiml: str | None = None, status_callback: str | None = None) -> str:
    data: dict[str, str] = {"To": to, "From": settings.twilio_from}
    if url:
        data["Url"] = url
        data["Method"] = "POST"
    elif twiml:
        data["Twiml"] = twiml
    else:
        raise ValueError("url or twiml required")
    if status_callback:
        data["StatusCallback"] = status_callback
        data["StatusCallbackMethod"] = "POST"
        data["StatusCallbackEvent"] = "initiated ringing answered completed"
    data["Timeout"] = "40"
    resp = await _post("/Calls.json", data)
    return resp["sid"]


async def send_sms(to: str, body: str) -> str:
    """One text message. Like every Twilio call it passes through the allowlist in _post."""
    resp = await _post("/Messages.json", {"To": to, "From": settings.twilio_from, "Body": body})
    return resp.get("sid", "")


def signature(url: str, params: dict[str, str], token: str) -> str:
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params))
    digest = hmac.new(token.encode(), payload.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(digest).decode()


def valid_signature(url: str, params: dict[str, str], provided: str | None) -> bool:
    """Twilio signs every webhook with the auth token. Unsigned or wrongly signed requests are refused.
    (Only the explicit TWILIO_VALIDATE_SIGNATURE=0 switch, for local testing, skips the check.)"""
    if not settings.twilio_validate:
        return True
    if not settings.twilio_token or not provided:
        return False
    return hmac.compare_digest(signature(url, params, settings.twilio_token), provided)
