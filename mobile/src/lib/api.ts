import Constants from "expo-constants";
import { cacheGet, cachePut, outboxAdd, outboxList, outboxRemove } from "./offline/cache";
import { searchVillages } from "./offline/catalog";
import "./offline/data"; // registers the bundled villages + templates
import { bundledVillage, handle as demoHandle, HttpError, localReply } from "./offline/demo";
import { setNet } from "./offline/net";

/**
 * Where the Minchu cloud lives. Set at build time with EXPO_PUBLIC_ENGINE_URL (or `extra.engineUrl`
 * in app.json). In development the Expo dev server's machine is used. An empty value means "no
 * server": the app then runs offline (saved data) or in demo mode.
 */
export function defaultEngineUrl(): string {
  const env = process.env.EXPO_PUBLIC_ENGINE_URL;
  if (env) return env.replace(/\/$/, "");
  const extra = (Constants.expoConfig?.extra ?? {}) as { engineUrl?: string };
  if (extra.engineUrl) return extra.engineUrl.replace(/\/$/, "");
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  if (host && host !== "localhost" && host !== "127.0.0.1") return `http://${host}:8000`;
  return "";
}

let base = defaultEngineUrl();
let demoMode = false;

export function setEngineUrl(url: string) {
  base = url.trim().replace(/\/$/, "");
}

export function engineUrl() {
  return base;
}

export const hasEngine = () => base.length > 0;

/** Demo mode: every call is answered by the on-device engine instead of the network. */
export function setDemoMode(on: boolean) {
  demoMode = on;
  setNet({ demo: on });
}

export const isDemoMode = () => demoMode;

export function wsUrl(topics: string[]) {
  return `${base.replace(/^http/, "ws")}/ws?topics=${encodeURIComponent(topics.join(","))}`;
}

export function audioUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return path.startsWith("http") ? path : `${base}${path}`;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface RespondResult {
  reply: string | null;
  audio_url: string | null;
  /** saved on the phone; it will be sent when the network is back */
  queued?: boolean;
}

/** Actions that are saved on the phone and sent later when there is no network. */
const QUEUEABLE = [/^\/api\/deliveries\/-?\d+\/respond$/, /^\/api\/reports$/, /^\/api\/checkon\/mark$/, /^\/api\/push\/register$/];
/** Responses that are not worth remembering. */
const NO_CACHE = [/^\/api\/health/, /^\/api\/villages\/search/];

async function rawRequest<T>(method: string, path: string, body?: unknown, timeoutMs = 12000): Promise<T> {
  if (!base) throw new ApiError(0, "Minchu cloud is not set up on this build");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      let msg = `${res.status}`;
      try {
        const j = await res.json();
        msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j);
      } catch {
        /* not json */
      }
      throw new ApiError(res.status, msg);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, `Cannot reach the Minchu cloud`);
  } finally {
    clearTimeout(timer);
  }
}

const OFFLINE_NOTE = "ಫೋನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ; ಇಂಟರ್ನೆಟ್ ಸಿಕ್ಕ ತಕ್ಷಣ ಕಳುಹಿಸಲಾಗುತ್ತದೆ.\nSaved on this phone. It will be sent as soon as you are online.";

/** No network: serve what is saved, search the bundled villages, or queue the action. */
async function offlineFallback<T>(method: string, path: string, body: unknown): Promise<T> {
  if (method === "GET") {
    if (path.startsWith("/api/villages/search")) {
      const qs = path.split("?")[1] ?? "";
      const get = (k: string) => {
        const m = qs.match(new RegExp(`(?:^|&)${k}=([^&]*)`));
        return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : "";
      };
      const hits = searchVillages(get("q"), Number(get("limit")) || 8);
      return hits.map((v) => ({ id: v.id, name: v.name, name_kn: v.kn, taluk: v.taluk, district: v.district, lat: v.lat, lon: v.lon, population: v.pop })) as T;
    }
    const hit = await cacheGet<T>(path);
    if (hit) {
      setNet({ usingCache: true });
      return hit.value;
    }
    const m = path.match(/^\/api\/villages\/(\d+)$/);
    const v = m ? bundledVillage(Number(m[1])) : null;
    if (v) return v as T;
    throw new ApiError(0, "No internet, and this has not been saved on the phone yet.");
  }
  if (QUEUEABLE.some((r) => r.test(path))) {
    const n = await outboxAdd({ method, path, body });
    setNet({ queued: n });
    if (/\/respond$/.test(path)) {
      const digit = (body as { digit?: string } | undefined)?.digit === "2" ? "2" : "1";
      return { ok: true, queued: true, reply: `${localReply(digit, "kn")}\n${OFFLINE_NOTE}`, audio_url: null } as T;
    }
    return { ok: true, queued: true } as T;
  }
  throw new ApiError(0, "No internet. Try again when you are back online.");
}

async function request<T>(method: string, path: string, body?: unknown, timeoutMs = 12000): Promise<T> {
  if (demoMode) {
    try {
      return (await demoHandle(method, path, body)) as T;
    } catch (e) {
      if (e instanceof HttpError) throw new ApiError(e.status, e.message);
      throw e;
    }
  }
  try {
    const out = await rawRequest<T>(method, path, body, timeoutMs);
    setNet({ cloud: "online", lastOk: Date.now(), usingCache: false });
    if (method === "GET" && !NO_CACHE.some((r) => r.test(path))) void cachePut(path, out);
    return out;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 0) throw e;
    setNet({ cloud: "offline" });
    return offlineFallback<T>(method, path, body);
  }
}

export const api = {
  get: <T,>(path: string) => request<T>("GET", path),
  post: <T,>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  patch: <T,>(path: string, body: unknown) => request<T>("PATCH", path, body),
};

/** Quick reachability check for onboarding / Settings (never falls back to saved data). */
export async function pingCloud(timeoutMs = 6000): Promise<{ villages: number; mode: string } | null> {
  try {
    const h = await rawRequest<{ villages: number; mode: string }>("GET", "/api/health", undefined, timeoutMs);
    setNet({ cloud: "online", lastOk: Date.now() });
    return h;
  } catch {
    setNet({ cloud: "offline" });
    return null;
  }
}

let flushing = false;

/** Send everything that was saved while offline. Safe to call any time. */
export async function flushOutbox(): Promise<number> {
  if (demoMode || flushing || !base) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const q of await outboxList()) {
      try {
        await rawRequest(q.method, q.path, q.body, 8000);
        await outboxRemove(q.id);
        sent++;
      } catch (e) {
        if (e instanceof ApiError && e.status > 0) await outboxRemove(q.id); // the server rejected it (e.g. alert expired): drop it
        else break; // still offline: try again later
      }
    }
  } finally {
    flushing = false;
    const left = (await outboxList()).length;
    setNet(sent ? { queued: left, cloud: "online", lastOk: Date.now() } : { queued: left });
  }
  return sent;
}

/** Make sure a person gets `app` deliveries (WebSocket/push) in addition to their other channels. */
export async function ensureAppChannel(p: Person) {
  if (p.channels.includes("app")) return;
  await api.patch(`/api/people/${p.id}`, { channels: [...p.channels, "app"] }).catch(() => {});
}

// ---------- shared types (subset of the engine's) ----------
export interface Person {
  id: number;
  name: string;
  name_kn: string;
  phone: string;
  village_id: number;
  language: string;
  role: string;
  channels: string[];
  keypad_phone: boolean;
  is_synthetic: boolean;
  is_demo: boolean;
  notes: string;
  village?: string;
  village_kn?: string;
  taluk?: string;
}

export interface VillageHit {
  id: number;
  name: string;
  name_kn: string;
  taluk: string;
  district: string;
  lat: number;
  lon: number;
  population: number;
}

export interface VillageDetail extends VillageHit {
  shelter: { kind: string; name: string; name_kn: string; lat: number; lon: number; distance_m: number; bearing: number } | null;
  shelter_text: Record<string, string>;
  registered: number;
  people: Record<string, number>;
  state: { level: string; alert_level: string; eta_min: number | null; alert_id: number | null } | null;
}

export interface CellT {
  id: string;
  lat: number;
  lon: number;
  radius_km: number;
  intensity: number;
  heading: number;
  speed_kmh: number;
  forecast: [number, number, number][];
}

export interface CheckonItem {
  alert_id: number;
  delivery_id: number;
  person: Person;
  village: string;
  village_kn: string;
  village_id: number;
  status: string;
  attempts: number;
  escalated: boolean;
  priority: number;
}
