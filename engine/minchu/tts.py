"""Text-to-speech for alert voice notes: Google Translate TTS (gTTS, free). Audio is cached on
disk and served from /audio/<file> so Telegram and the apps can play it."""

from __future__ import annotations

import asyncio
import hashlib
import logging
from pathlib import Path

from .config import settings

log = logging.getLogger("minchu.tts")

LANG_CODES = {"kn": "kn-IN", "hi": "hi-IN", "te": "te-IN", "en": "en-IN"}

_locks: dict[str, asyncio.Lock] = {}


def _key(text: str, lang: str) -> str:
    return hashlib.sha1(f"{lang}|{text}".encode()).hexdigest()[:20]


def cached_path(text: str, lang: str) -> Path | None:
    p = settings.audio_dir / f"{_key(text, lang)}.mp3"
    return p if p.exists() and p.stat().st_size > 0 else None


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
        if settings.gtts_enabled:
            out = settings.audio_dir / f"{k}.mp3"
            try:
                if await asyncio.wait_for(asyncio.to_thread(_gtts, text, lang, out), timeout=25):
                    return f"/audio/{out.name}", "gtts"
            except Exception as exc:
                log.warning("gTTS failed: %r", exc)
                out.unlink(missing_ok=True)
    return None, "none"
