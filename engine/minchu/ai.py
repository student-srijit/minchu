"""Claude integration: alert personalisation, situation briefs, storm reports.

All three are optional. With no ANTHROPIC_API_KEY (or on any API error) the
callers fall back to deterministic templates, so a missing key never blocks
an alert from going out.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from .config import settings
from .messages import LANG_NAMES, round_eta, validate_ai_text

log = logging.getLogger("minchu.ai")

_client = None
FALLBACK_BETA = "server-side-fallback-2026-07-01"

# Result of the startup credential check; None = not checked yet.
status: dict[str, Any] = {"ok": None, "error": ""}


def available() -> bool:
    return settings.claude_enabled and status["ok"] is not False


async def verify() -> None:
    """Free credential check at startup (Models API, no tokens). A rejected key
    marks Claude unavailable so the UI is honest and alerts use templates."""
    if not settings.claude_enabled:
        status.update(ok=False, error="ANTHROPIC_API_KEY not set")
        return
    import anthropic

    try:
        await _get_client().models.retrieve(settings.claude_model)
        status.update(ok=True, error="")
        log.info("Claude credentials verified (%s)", settings.claude_model)
    except anthropic.AuthenticationError:
        status.update(ok=False, error="API key rejected (401) - check ANTHROPIC_API_KEY")
        log.warning("Claude disabled: ANTHROPIC_API_KEY was rejected; alerts will use templates")
    except anthropic.NotFoundError:
        status.update(ok=False, error=f"model {settings.claude_model} not available to this key")
    except Exception as exc:  # offline etc. - keep trying per request
        status.update(ok=None, error=f"not verified: {exc.__class__.__name__}")


def _get_client():
    global _client
    if _client is None:
        import anthropic

        _client = anthropic.AsyncAnthropic(max_retries=1, timeout=25.0)
    return _client


def _first_text(response: Any) -> str:
    if getattr(response, "stop_reason", None) == "refusal":
        return ""
    for block in response.content:
        if block.type == "text":
            return block.text
    return ""


async def _create(**kwargs: Any) -> Any:
    """beta.messages.create with server-side refusal fallback enabled."""
    client = _get_client()
    try:
        return await client.beta.messages.create(betas=[FALLBACK_BETA], fallbacks="default", **kwargs)
    except TypeError:
        # older SDKs without the typed `fallbacks` param
        return await client.beta.messages.create(
            betas=[FALLBACK_BETA], extra_body={"fallbacks": "default"}, **kwargs
        )


ALERT_SYSTEM = """You write life-safety lightning alerts that are read aloud by phone to farmers in rural Karnataka, India, many of whom cannot read.

Rules:
- Write in the requested language, in simple spoken words a farmer uses (no officialese, no English words in non-English text except place names).
- Keep every fact from the reference alert: the exact number of minutes, the shelter and its direction/distance, "do not stand under trees", and the keypad instructions (1 = safe, 2 = need help) using the digits 1 and 2.
- Do not add new facts, numbers, or advice that is not in the reference. Do not mention AI.
- At most 3 short sentences plus the keypad line. Under 450 characters.
- Also give an accurate English translation of what you wrote."""

ALERT_SCHEMA = {
    "type": "object",
    "properties": {
        "message": {"type": "string"},
        "english": {"type": "string"},
    },
    "required": ["message", "english"],
    "additionalProperties": False,
}


async def personalise_alert(
    *, level: str, lang: str, village: dict, eta: float | None, reference_text: str, reference_en: str
) -> tuple[str, str] | None:
    """Returns (message, english) or None to use the template."""
    if not (available() and settings.ai_messages) or level not in {"warning", "danger"}:
        return None
    eta_r = round_eta(eta)
    prompt = (
        f"Language: {LANG_NAMES.get(lang, 'English')} ({lang})\n"
        f"Alert level: {level}\n"
        f"Village: {village.get('name')} ({village.get('name_kn') or ''}), {village.get('taluk')} taluk, {village.get('district')} district\n"
        f"Minutes until lightning can reach the village: {eta_r}\n"
        f"Reference alert (must keep all facts):\n{reference_text}\n\n"
        f"Reference in English:\n{reference_en}\n\n"
        "Rewrite the alert so it sounds natural and urgent when spoken, addressed to people of this village."
    )
    try:
        resp = await _create(
            model=settings.claude_model,
            max_tokens=1200,
            system=ALERT_SYSTEM,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": ALERT_SCHEMA}},
            messages=[{"role": "user", "content": prompt}],
        )
        raw = _first_text(resp)
        if not raw:
            return None
        data = json.loads(raw)
        msg, en = data["message"].strip(), data["english"].strip()
        if not validate_ai_text(msg, level, eta_r):
            log.warning("AI alert failed validation; using template")
            return None
        return msg, en
    except Exception as exc:  # any failure => template
        log.warning("Claude alert personalisation failed: %r", exc)
        return None


BRIEF_SYSTEM = """You are the duty analyst in a district emergency operations centre in Karnataka, India, during a lightning event.
Write a situation brief for the taluk / district disaster officer from the live data given.
Format (Markdown):
**Situation** - 2 sentences: where the storms are, where they are heading, how fast.
**Priority actions** - 3 to 5 numbered, concrete actions naming villages/taluks and people counts from the data (e.g. who has not confirmed safe, help requests).
**Outlook** - 1-2 sentences on the next 60 minutes.
Be specific, calm and brief (under 220 words). Only use facts in the data; never invent numbers or places."""


async def situation_brief(state: dict) -> str | None:
    if not available():
        return None
    try:
        resp = await _create(
            model=settings.claude_model,
            max_tokens=4000,
            system=BRIEF_SYSTEM,
            output_config={"effort": "medium"},
            messages=[{"role": "user", "content": "Live data (JSON):\n" + json.dumps(state, ensure_ascii=False, default=str)}],
        )
        return _first_text(resp).strip() or None
    except Exception as exc:
        log.warning("Claude situation brief failed: %r", exc)
        return None


REPORT_SYSTEM = """You write post-event reports for a district disaster management authority in Karnataka, India, after a lightning/thunderstorm episode handled by the Minchu last-mile warning system.
Write in Markdown with these sections: ## Summary, ## Timeline, ## Reach and response, ## Gaps and follow-ups, ## Recommendations.
Use only the numbers and names in the data. Be factual and concise (300-450 words). Mention villages with the most unconfirmed people and any help requests so officers can follow up."""


async def storm_report(stats: dict) -> str | None:
    if not available():
        return None
    try:
        resp = await _create(
            model=settings.claude_model,
            max_tokens=8000,
            system=REPORT_SYSTEM,
            output_config={"effort": "medium"},
            messages=[{"role": "user", "content": "Event data (JSON):\n" + json.dumps(stats, ensure_ascii=False, default=str)}],
        )
        return _first_text(resp).strip() or None
    except Exception as exc:
        log.warning("Claude storm report failed: %r", exc)
        return None
