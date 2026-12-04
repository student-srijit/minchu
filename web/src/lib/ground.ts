"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { GroundT } from "./types";

export const GROUND_MINUTES = 180;
const REFRESH_MS = 30_000;

export interface GroundState {
  data: GroundT | null;
  /** true once the engine has answered at least once (so "no reports" is a fact, not a loading state) */
  loaded: boolean;
  /** the engine has no /api/ground (older server): the layer stays quiet instead of showing errors */
  unavailable: boolean;
}

/**
 * Citizen reports (people who tapped "I saw lightning"). Polls every 30 s, only while `enabled` and the tab is
 * visible. A failed refresh keeps the last good data: a map should not blank out because of one dropped request.
 */
export function useGround(enabled: boolean, minutes = GROUND_MINUTES): GroundState {
  const [state, setState] = useState<GroundState>({ data: null, loaded: false, unavailable: false });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = () => {
      if (!alive) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        timer = setTimeout(load, REFRESH_MS);
        return;
      }
      api
        .get<GroundT>(`/api/ground?minutes=${minutes}`)
        .then((d) => alive && setState({ data: d, loaded: true, unavailable: false }))
        .catch((e) => {
          if (!alive) return;
          if (e instanceof ApiError && e.status === 404) setState({ data: null, loaded: true, unavailable: true });
          // any other failure: keep what we have and try again at the next tick
        })
        .finally(() => {
          if (alive) timer = setTimeout(load, REFRESH_MS);
        });
    };
    load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, minutes]);

  return enabled ? state : { data: null, loaded: false, unavailable: false };
}
