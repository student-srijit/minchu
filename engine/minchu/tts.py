"""Text-to-speech for alert calls: Sarvam AI (natural Indian voices) first,
Google Translate TTS (gTTS, free) as fallback. Audio is cached on disk and
served from /audio/<file> so Twilio, Telegram and the apps can play it."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
from pathlib import Path

import httpx

from .config import settings

log = logging.getLogger("minchu.tts")

SARVAM_TTS = "https://api.sarvam.ai/text-to-speech"
SARVAM_STT = "https://api.sarvam.ai/speech-to-text"
LANG_CODES = {"kn": "kn-IN", "hi": "hi-IN", "te": "te-IN", "en": "en-IN"}

_locks: dict[str, asyncio.Lock] = {}


def _key(text: str, lang: str) -> str:
    return hashlib.sha1(f"{lang}|{text}".encode()).hexdigest()[:20]


def cached_path(text: str, lang: str) -> Path | None:
    k = _key(text, lang)
    for ext in ("wav", "mp3"):
        p = settings.audio_dir / f"{k}.{ext}"
        if p.exists() and p.stat().st_size > 0:
            return p
    return None


async def _sarvam(text: str, lang: str, out: Path) -> bool:
    payload = {
        "text": text,
        "target_language_code": LANG_CODES.get(lang, "en-IN"),
        "speaker": settings.sarvam_speaker,
        "model": settings.sarvam_tts_model,
    }
    headers = {"api-subscription-key": settings.sarvam_key}
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(SARVAM_TTS, json=payload, headers=headers)
        if r.status_code in (400, 422):  # older API shape used "inputs": [...]
            legacy = {**{k: v for k, v in payload.items() if k != "text"}, "inputs": [text]}
            r = await client.post(SARVAM_TTS, json=legacy, headers=headers)
        r.raise_for_status()
        audios = r.json().get("audios") or []
        if not audios:
            return False
        out.write_bytes(base64.b64decode(audios[0]))
        return True


def _gtts(text: str, lang: str, out: Path) -> bool:
    from gtts import gTTS

    gTTS(text=text, lang=lang if lang in LANG_CODES else "en", slow=False).save(str(out))
    return out.exists() and out.stat().st_size > 0


async def synthesize(text: str, lang: str) -> tuple[str | None, str]:
    """Returns (url_path, provider). url_path like '/audio/ab12.mp3' or None."""
    if not text:
        return None, "none"
    settings.audio_dir.mkdir(parents=True, exist_ok=True)
    hit = cached_path(text, lang)
    if hit:
        return f"/audio/{hit.name}", "cache"
    k = _key(text, lang)
    lock = _locks.setdefault(k, asyncio.Lock())
    async with lock:
        hit = cached_path(text, lang)
        if hit:
            return f"/audio/{hit.name}", "cache"
        if settings.sarvam_enabled:
            out = settings.audio_dir / f"{k}.wav"
            try:
                if await _sarvam(text, lang, out):
                    return f"/audio/{out.name}", "sarvam"
            except Exception as exc:
                log.warning("Sarvam TTS failed (%r); falling back to gTTS", exc)
                out.unlink(missing_ok=True)
        if settings.gtts_enabled:
            out = settings.audio_dir / f"{k}.mp3"
            try:
                if await asyncio.wait_for(asyncio.to_thread(_gtts, text, lang, out), timeout=25):
                    return f"/audio/{out.name}", "gtts"
            except Exception as exc:
                log.warning("gTTS failed: %r", exc)
                out.unlink(missing_ok=True)
    return None, "none"


async def transcribe(audio: bytes, filename: str, lang: str | None = None) -> str | None:
    """Speech-to-text via Sarvam (used to register villagers by voice)."""
    if not settings.sarvam_enabled:
        return None
    data = {"model": settings.sarvam_stt_model}
    if lang:
        data["language_code"] = LANG_CODES.get(lang, "unknown")
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            SARVAM_STT,
            headers={"api-subscription-key": settings.sarvam_key},
            data=data,
            files={"file": (filename, audio)},
        )
        r.raise_for_status()
        return r.json().get("transcript")
