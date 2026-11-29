import { useSyncExternalStore } from "react";

/** Connection state shown by the offline banner and Settings. */
export interface NetState {
  /** is the Minchu cloud reachable right now? */
  cloud: "unknown" | "online" | "offline";
  /** running on the built-in demo engine (no server needed) */
  demo: boolean;
  /** actions saved on the phone, waiting to be sent */
  queued: number;
  /** last time a request to the cloud succeeded */
  lastOk: number | null;
  /** the screen is showing saved data because the cloud was unreachable */
  usingCache: boolean;
}

let state: NetState = { cloud: "unknown", demo: false, queued: 0, lastOk: null, usingCache: false };
const subs = new Set<() => void>();

export const getNet = () => state;

export function setNet(p: Partial<NetState>) {
  const next = { ...state, ...p };
  if ((Object.keys(next) as (keyof NetState)[]).every((k) => next[k] === state[k])) return;
  state = next;
  subs.forEach((f) => f());
}

function subscribe(f: () => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

export function useNet(): NetState {
  return useSyncExternalStore(subscribe, getNet, getNet);
}
