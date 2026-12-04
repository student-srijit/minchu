"""A tiny in-memory sliding-window rate limiter (per key, e.g. an IP address or a Telegram chat)."""

from __future__ import annotations

import time


class RateLimiter:
    def __init__(self, limit: int, window_s: float = 3600.0) -> None:
        self.limit = limit
        self.window = window_s
        self._hits: dict[str, list[float]] = {}

    def allow(self, key: str) -> bool:
        """Record one use of `key`; False (and nothing recorded) when it has used up its allowance."""
        now = time.monotonic()
        hits = [t for t in self._hits.get(key, []) if now - t < self.window]
        if len(hits) >= self.limit:
            self._hits[key] = hits
            return False
        hits.append(now)
        self._hits[key] = hits
        if len(self._hits) > 5000:  # keep memory bounded on a long-running server
            for k in [k for k, v in self._hits.items() if not v or now - v[-1] >= self.window]:
                self._hits.pop(k, None)
        return True

    def reset(self) -> None:
        self._hits.clear()
