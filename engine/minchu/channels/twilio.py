"""Twilio REST + TwiML helpers (voice IVR, SMS, WhatsApp). Uses plain HTTPS
so there is no SDK dependency; the request validator implements Twilio's
documented HMAC-SHA1 signature scheme."""

from __future__ import annotations

import base64
import hashlib
import hmac
from xml.sax.saxutils import escape

import httpx

from ..config import settings

API = "https://api.twilio.com/2010-04-01/Accounts/{sid}"
VOICES = {
    "kn": ("kn-IN", "Google.kn-IN-Standard-A"),
    "hi": ("hi-IN", "Google.hi-IN-Standard-A"),
    "te": ("te-IN", "Google.te-IN-Standard-A"),
    "en": ("en-IN", "Google.en-IN-Standard-A"),
}


class TwilioError(RuntimeError):
    pass


def _auth() -> tuple[str, str]:
    return settings.twilio_sid, settings.twilio_token


async def _post(path: str, data: dict) -> dict:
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
        inner = (
            f'<Gather numDigits="1" timeout="8" action="{escape(gather_action)}" method="POST">'
            f"{body}</Gather>"
        )
        tail = f'<Redirect method="POST">{escape(repeat_url)}</Redirect>' if repeat_url else ""
        return f'<?xml version="1.0" encoding="UTF-8"?><Response>{inner}{tail}</Response>'
    return f'<?xml version="1.0" encoding="UTF-8"?><Response>{body}{body}</Response>'


def say_twiml(text: str, lang: str, audio_url: str | None = None, hangup: bool = True) -> str:
    end = "<Hangup/>" if hangup else ""
    return f'<?xml version="1.0" encoding="UTF-8"?><Response>{speak(text, lang, audio_url)}{end}</Response>'


def gather_twiml(text: str, lang: str, action: str, num_digits: int = 1, audio_url: str | None = None) -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8"?><Response>'
        f'<Gather numDigits="{num_digits}" timeout="10" action="{escape(action)}" method="POST">'
        f"{speak(text, lang, audio_url)}</Gather>{_say(text, lang)}</Response>"
    )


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


async def send_sms(to: str, body: str, status_callback: str | None = None) -> str:
    data = {"To": to, "From": settings.twilio_from, "Body": body}
    if status_callback:
        data["StatusCallback"] = status_callback
    resp = await _post("/Messages.json", data)
    return resp["sid"]


async def send_whatsapp(to: str, body: str, media_url: str | None = None) -> str:
    to_addr = to if to.startswith("whatsapp:") else f"whatsapp:{to}"
    from_addr = settings.twilio_whatsapp_from
    if not from_addr.startswith("whatsapp:"):
        from_addr = f"whatsapp:{from_addr}"
    data = {"To": to_addr, "From": from_addr, "Body": body}
    if media_url:
        data["MediaUrl"] = media_url
    resp = await _post("/Messages.json", data)
    return resp["sid"]


def signature(url: str, params: dict[str, str], token: str) -> str:
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params))
    digest = hmac.new(token.encode(), payload.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(digest).decode()


def valid_signature(url: str, params: dict[str, str], provided: str | None) -> bool:
    if not settings.twilio_token or not settings.twilio_validate:
        return True
    if not provided:
        return False
    return hmac.compare_digest(signature(url, params, settings.twilio_token), provided)
