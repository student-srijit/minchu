import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { ApiError, api } from "./api";
import { household } from "./household";
import { askPermission, getFix } from "./location";

/**
 * Live location for a help request. While a request is open and this phone is running Minchu, the phone sends its
 * position to the engine about every 15 seconds so the village volunteer can find the person. Only the latest point
 * is kept, only the village's volunteers can see it, and it is wiped when the request is resolved. It stops when the
 * person taps Stop, when the volunteer resolves the request, or after two hours.
 * Honest limit: it runs while the app is open (a locked or closed phone pauses it).
 */
const MAX_MS = 2 * 60 * 60 * 1000;

let sub: Location.LocationSubscription | null = null;
let requestId: number | null = null;
let startedAt = 0;
let sendingUntil = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const isSharing = () => requestId !== null;
export const sharingRequest = () => requestId;

export function stopSharing() {
  sub?.remove();
  sub = null;
  requestId = null;
  emit();
}

async function push(id: number, lat: number, lon: number, accuracy: number | null) {
  if (Date.now() < sendingUntil) return; // one in flight at a time
  sendingUntil = Date.now() + 4000;
  try {
    await api.post(`/api/me/help/${id}/location`, { lat, lon, ...(accuracy != null ? { accuracy_m: accuracy } : {}) }, 8000);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 409 || e.status === 404)) stopSharing(); // resolved (or gone): stop quietly
  }
}

export async function startSharing(id: number) {
  if (requestId === id && sub) return;
  stopSharing();
  if ((await askPermission()) !== "granted") return;
  requestId = id;
  startedAt = Date.now();
  emit();
  try {
    sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 10 }, (pos) => {
      if (requestId !== id) return;
      if (Date.now() - startedAt > MAX_MS) return stopSharing();
      void push(id, pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy ?? null);
    });
  } catch {
    stopSharing();
  }
}

/** Press help for "self" or a dependant: send the current location with it, then keep sharing it live. */
export async function sendHelp(subject: "self" | number): Promise<{ queued: boolean }> {
  const granted = (await askPermission()) === "granted";
  const fix = granted ? await getFix(4000) : null;
  const r = await household.report(subject, "help", fix);
  if (r.request_id) void startSharing(r.request_id);
  return { queued: !!r.queued };
}

/** After help was pressed through the alert's big button (the engine opened the request): find it and start sharing. */
export async function startForOpenRequest(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await api.get<{ items: { id: number; status: string }[] }>("/api/me/help");
      const open = r.items.find((x) => x.status !== "resolved");
      if (open) return void (await startSharing(open.id));
    } catch {
      /* offline: the request will exist once the answer is sent */
    }
    await new Promise((res) => setTimeout(res, 2500));
  }
}

export function useSharing(): number | null {
  const [id, setId] = useState<number | null>(requestId);
  useEffect(() => {
    const l = () => setId(requestId);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return id;
}
