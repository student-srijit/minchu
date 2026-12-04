"""WebSocket fan-out to dashboards, phone simulators, beacons and apps."""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import WebSocket

log = logging.getLogger("minchu.ws")


class Hub:
    def __init__(self) -> None:
        self.clients: dict[WebSocket, set[str]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket, topics: set[str]) -> None:
        await ws.accept()
        async with self._lock:
            self.clients[ws] = topics or {"*"}

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self.clients.pop(ws, None)

    def set_topics(self, ws: WebSocket, topics: set[str]) -> None:
        if ws in self.clients:
            self.clients[ws] = topics or {"*"}

    def has_topic(self, topic: str) -> bool:
        """Is anyone connected and listening on `topic` right now?"""
        return any(topic in t for t in self.clients.values())

    @property
    def count(self) -> int:
        return len(self.clients)

    async def publish(self, topic: str, message: dict[str, Any]) -> None:
        """Send to every client subscribed to `topic` (or to '*')."""
        if not self.clients:
            return
        data = json.dumps(message, ensure_ascii=False, default=str, separators=(",", ":"))
        dead = []
        for ws, topics in list(self.clients.items()):
            if "*" in topics or topic in topics:
                try:
                    await asyncio.wait_for(ws.send_text(data), timeout=2.0)
                except Exception:
                    dead.append(ws)
        for ws in dead:
            await self.disconnect(ws)
