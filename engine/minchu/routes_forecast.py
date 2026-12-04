"""HTTP routes for the field safety clock (/api/forecast) and generic speech (/api/speak).

Kept in their own router so they do not touch api.py. main.create_app binds the Core and includes the router.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from . import forecast, tts
from .ratelimit import RateLimiter

router = APIRouter()
_core = None  # set by bind(); only used to read the village list
_speak_limit = RateLimiter(60, 3600)  # speech clips per hour per address (each one is a call to a free TTS service)


def bind(core) -> None:  # noqa: ANN001
    global _core
    _core = core


def _ip(request: Request) -> str:
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "?")).split(",")[0].strip()


@router.get("/api/forecast")
async def get_forecast(village_id: int = Query(..., ge=1)) -> dict:
    """24-hour lightning-risk forecast for one village, with a plain-language summary in kn/hi/te/en.
    A model forecast, not observed lightning (see minchu/forecast.py)."""
    v = _core.villages.get(village_id) if _core is not None else None
    if not v:
        raise HTTPException(404, "unknown village")
    try:
        return await forecast.forecast_for(v)
    except forecast.ForecastUnavailable as exc:
        raise HTTPException(503, f"No weather source is answering right now ({exc}). Try again in a few minutes.")


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    language: Literal["kn", "hi", "te", "en"] = "kn"


@router.post("/api/speak")
async def speak(body: SpeakIn, request: Request) -> dict:
    """Text to speech (gTTS, free, cached) so the app can read an answer aloud in Kannada."""
    text = body.text.strip()
    if not text:
        raise HTTPException(422, "text is empty")
    if not _speak_limit.allow(_ip(request)):
        raise HTTPException(429, "too many speech requests from this address; try again later")
    url, provider = await tts.synthesize(text, body.language)
    if not url:
        raise HTTPException(503, "speech is not available right now")
    return {"audio_url": url, "provider": provider}
