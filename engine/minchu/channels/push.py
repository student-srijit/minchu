"""Expo push notifications for the Mitra app (no API key required)."""

from __future__ import annotations

import logging

import httpx

log = logging.getLogger("minchu.push")
EXPO_PUSH = "https://exp.host/--/api/v2/push/send"


async def send_push(tokens: list[str], title: str, body: str, data: dict | None = None, critical: bool = True) -> int:
    tokens = [t for t in tokens if t and t.startswith(("ExponentPushToken", "ExpoPushToken"))]
    if not tokens:
        return 0
    messages = [
        {
            "to": tok,
            "title": title,
            "body": body,
            "data": data or {},
            "sound": "default",
            "priority": "high",
            "channelId": "lightning-alerts" if critical else "default",
        }
        for tok in tokens
    ]
    sent = 0
    async with httpx.AsyncClient(timeout=15) as client:
        for k in range(0, len(messages), 100):
            try:
                r = await client.post(EXPO_PUSH, json=messages[k : k + 100], headers={"Accept": "application/json"})
                r.raise_for_status()
                sent += len(messages[k : k + 100])
            except Exception as exc:
                log.warning("expo push failed: %r", exc)
    return sent
