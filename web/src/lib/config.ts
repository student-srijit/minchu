"use client";

import { useSyncExternalStore } from "react";
import { api, hasAdminToken, subscribeAdmin } from "./api";
import type { EngineConfig } from "./types";

/** One shared copy of /api/config for the whole tab (nav, dashboard, join page...). */
let config: EngineConfig | null = null;
let loading = false;
const subs = new Set<() => void>();

function notify() {
  subs.forEach((f) => f());
}

export function refreshConfig() {
  if (loading) return;
  loading = true;
  api
    .get<EngineConfig>("/api/config")
    .then((c) => {
      config = c;
      notify();
    })
    .catch(() => {
      // engine asleep or unreachable: try again shortly until it answers
      if (!config) setTimeout(refreshConfig, 4000);
    })
    .finally(() => {
      loading = false;
    });
}

function subscribe(cb: () => void) {
  subs.add(cb);
  if (!config) refreshConfig();
  return () => {
    subs.delete(cb);
  };
}

export function useConfig(): EngineConfig | null {
  return useSyncExternalStore(subscribe, () => config, () => null);
}

/**
 * Operators (people who may run drills) are those holding the operator token. On an engine that has no
 * token configured at all (local development) everyone is an operator, because nothing is protected.
 */
export function useIsAdmin(): boolean {
  const token = useSyncExternalStore(subscribeAdmin, hasAdminToken, () => false);
  const c = useConfig();
  return token || (!!c && !c.admin_protected);
}
