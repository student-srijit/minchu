"use client";

import { useSyncExternalStore } from "react";
import { api, WS_URL } from "./api";
import type { EventT, GridT, Snapshot, TimelinePoint, VillageLite, WeatherT, DeliveryT } from "./types";

/**
 * One WebSocket per tab, shared by every component through a tiny external store.
 * Components subscribe with a selector so a 1 Hz snapshot only re-renders what changed.
 */
export interface EngineState {
  connected: boolean;
  snapshot: Snapshot | null;
  grid: GridT | null;
  events: EventT[];
  weather: WeatherT[];
  timeline: TimelinePoint[];
  villages: Map<number, VillageLite>;
  villagesLoaded: boolean;
  lastDelivery: DeliveryT | null;
  resetCount: number;
}

let state: EngineState = {
  connected: false,
  snapshot: null,
  grid: null,
  events: [],
  weather: [],
  timeline: [],
  villages: new Map(),
  villagesLoaded: false,
  lastDelivery: null,
  resetCount: 0,
};

const listeners = new Set<() => void>();
let ws: WebSocket | null = null;
let started = false;
let retry = 0;

function set(patch: Partial<EngineState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getState() {
  return state;
}

async function loadVillages() {
  try {
    const res = await api.get<{ fields: string[]; rows: (string | number)[][] }>("/api/villages");
    const m = new Map<number, VillageLite>();
    for (const r of res.rows) {
      const v: VillageLite = {
        id: r[0] as number,
        name: r[1] as string,
        name_kn: r[2] as string,
        lat: r[3] as number,
        lon: r[4] as number,
        taluk: r[5] as string,
        district: r[6] as string,
        population: r[7] as number,
        place: r[8] === "t" ? "town" : "village",
      };
      m.set(v.id, v);
    }
    set({ villages: m, villagesLoaded: true });
  } catch {
    setTimeout(loadVillages, 3000);
  }
}

async function loadState() {
  try {
    const s = await api.get<Snapshot & { grid: GridT | null; events: EventT[]; weather: WeatherT[]; timeline: TimelinePoint[] }>("/api/state");
    set({ snapshot: s, grid: s.grid, events: s.events, weather: s.weather, timeline: s.timeline });
  } catch {
    /* engine not up yet; ws retry will handle it */
  }
}

function connect() {
  try {
    ws = new WebSocket(`${WS_URL}?topics=dashboard`);
  } catch {
    scheduleReconnect();
    return;
  }
  ws.onopen = () => {
    retry = 0;
    set({ connected: true });
    loadState();
    if (!state.villagesLoaded) loadVillages();
  };
  ws.onclose = () => {
    set({ connected: false });
    scheduleReconnect();
  };
  ws.onerror = () => ws?.close();
  ws.onmessage = (ev) => {
    let msg: { type: string; [k: string]: unknown };
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    switch (msg.type) {
      case "snapshot": {
        const snap = msg as unknown as Snapshot;
        const tl = state.timeline;
        const s = snap.stats;
        let timeline = tl;
        const last = tl[tl.length - 1];
        if ((s.people.alerted > 0 || snap.cells.length > 0) && (!last || new Date(snap.t).getTime() - new Date(last.t).getTime() >= 60_000)) {
          timeline = [
            ...tl.slice(-399),
            { t: snap.t, alerted: s.people.alerted, safe: s.people.safe, help: s.people.help, pending: s.people.pending, villages: s.villages.warning + s.villages.danger, strikes: s.strikes.last_10min },
          ];
        }
        set({ snapshot: snap, timeline });
        break;
      }
      case "grid":
        set({ grid: msg.grid as GridT });
        break;
      case "event":
        set({ events: [msg.event as EventT, ...state.events].slice(0, 200) });
        break;
      case "weather":
        set({ weather: msg.weather as WeatherT[] });
        break;
      case "delivery":
        set({ lastDelivery: msg.delivery as DeliveryT });
        break;
      case "reset":
        set({ events: [], timeline: [], grid: null, resetCount: state.resetCount + 1 });
        break;
    }
  };
}

function scheduleReconnect() {
  retry = Math.min(retry + 1, 6);
  setTimeout(connect, 500 * 2 ** retry);
}

function ensureStarted() {
  if (started || typeof window === "undefined") return;
  started = true;
  connect();
  loadVillages();
}

function subscribe(cb: () => void) {
  ensureStarted();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const serverState = state;

export function useEngine<T>(selector: (s: EngineState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(serverState),
  );
}
