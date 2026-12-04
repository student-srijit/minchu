"use client";

import { useSyncExternalStore } from "react";

/**
 * localStorage as a React external store. Everything stored this way is a per-viewer convenience (a remembered
 * village, ticks on a checklist): every read and write is wrapped in try/catch, and the page works without it.
 * The server snapshot is "" so a static export and the first client render agree, then the real value appears.
 */
const EVENT = "minchu-local-change";

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function readLocal(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private window, blocked site data): the value just is not remembered */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useLocalString(key: string): string {
  return useSyncExternalStore(subscribe, () => readLocal(key), () => "");
}

/** True once the page has hydrated in the browser (false in the static HTML), without an effect. */
export function useHydrated(): boolean {
  return useSyncExternalStore(() => () => {}, () => true, () => false);
}
