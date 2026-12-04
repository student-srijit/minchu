import Constants from "expo-constants";
import { cacheGet, cachePut, outboxAdd, outboxList, outboxRemove } from "./offline/cache";
import { searchVillages } from "./offline/catalog";
import "./offline/data"; // registers the bundled villages + templates
import { bundledVillage, localReply } from "./offline/bundled";
import { setNet } from "./offline/net";

/**
 * Where the Minchu cloud lives. Set at build time with EXPO_PUBLIC_ENGINE_URL (or `extra.engineUrl`
 * in app.json). In development the Expo dev server's machine is used. An empty value means "no
 * server": the app then shows only what it has saved on the phone.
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

export function setEngineUrl(url: string) {
  base = url.trim().replace(/\/$/, "");
}

export function engineUrl() {
  return base;
}

export const hasEngine = () => base.length > 0;

/**
 * The active account's token. Sent as `Authorization: Bearer ...` on every request. A phone can remember
 * several accounts: `authOwner` is the person the token belongs to, so saved actions can be tied to
 * (and later sent as) the account that made them.
 */
let authToken: string | null = null;
let authOwner: number | null = null;
let onUnauthorized: ((tokenUsed: string, owner: number | null) => void) | null = null;
let tokenLookup: (personId: number) => string | null = () => null;

export function setAuth(personId: number | null, token: string | null) {
  authOwner = personId && token ? personId : null;
  authToken = token || null;
}

export const getAuthToken = () => authToken;
export const getAuthOwner = () => authOwner;

/** How to find a saved account's token (set by the accounts module), used to send its saved actions. */
export function setTokenLookup(fn: (personId: number) => string | null) {
  tokenLookup = fn;
}

/** Called when the server says a token we sent is no longer valid: `owner` is whose account it was. */
export function setUnauthorizedHandler(fn: ((tokenUsed: string, owner: number | null) => void) | null) {
  onUnauthorized = fn;
}

export function wsUrl(topics: string[]) {
  const token = authToken ? `&token=${encodeURIComponent(authToken)}` : "";
  return `${base.replace(/^http/, "ws")}/ws?topics=${encodeURIComponent(topics.join(","))}${token}`;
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
const QUEUEABLE = [
  /^\/api\/deliveries\/-?\d+\/respond$/,
  /^\/api\/reports$/,
  /^\/api\/checkon\/mark$/,
  /^\/api\/push\/register$/,
  /^\/api\/me\/safety(\/family)?$/, // 'is my family safe' must not be lost to a dead signal in a storm
  /^\/api\/(dependants|people)\/\d+\/verify$/,
  /^\/api\/field-notes$/,
];
/** Responses that are not worth remembering. */
const NO_CACHE = [/^\/api\/health/, /^\/api\/villages\/search/, /^\/api\/ground/];

/** Send as a specific saved account instead of the active one (used for that account's saved actions). */
type As = { token: string; owner: number | null };

async function rawRequest<T>(method: string, path: string, body?: unknown, timeoutMs = 12000, as?: As): Promise<T> {
  if (!base) throw new ApiError(0, "Minchu cloud is not set up on this build");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const tokenUsed = as ? as.token : authToken;
    const ownerUsed = as ? as.owner : authOwner;
    const headers: Record<string, string> = {};
    // A FormData body (a voice recording) is sent as multipart: fetch sets the Content-Type and boundary itself.
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    if (tokenUsed) headers.Authorization = `Bearer ${tokenUsed}`;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (res.status === 401 && tokenUsed && !path.startsWith("/api/auth/login")) onUnauthorized?.(tokenUsed, ownerUsed);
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
    const n = await outboxAdd({ method, path, body, owner: authOwner });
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
  /** `timeoutMs` is for slow calls such as uploading a voice note for transcription. */
  post: <T,>(path: string, body: unknown = {}, timeoutMs?: number) => request<T>("POST", path, body, timeoutMs),
  patch: <T,>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T,>(path: string) => request<T>("DELETE", path),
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

/**
 * Send everything that was saved while offline. Safe to call any time. Each saved action is sent with
 * the sign-in code of the account that made it (not whoever is active now), so one person's "I'm safe"
 * can never go out as someone else's. If that account was removed or its code is dead, the action is dropped.
 */
export async function flushOutbox(): Promise<number> {
  if (flushing || !base) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const q of await outboxList()) {
      let as: As | undefined;
      if (q.owner != null) {
        const token = tokenLookup(q.owner);
        if (!token) {
          await outboxRemove(q.id);
          continue;
        }
        as = { token, owner: q.owner };
      }
      try {
        await rawRequest(q.method, q.path, q.body, 8000, as);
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
/** What registering returns: the person, plus their sign-in code (shown once by the server). */
export type Registered = Person & { token: string };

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
