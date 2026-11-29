"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  const id = window.setInterval(cb, 15_000);
  return () => window.clearInterval(id);
}

function snapshot() {
  return new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Wall-clock HH:MM that is safe to render (server snapshot is a placeholder). */
export function useClock(): string {
  return useSyncExternalStore(subscribe, snapshot, () => "--:--");
}
