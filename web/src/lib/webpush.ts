/**
 * Browser Web Push helpers. Pure functions + one tiny fetch wrapper, no React and no path aliases, so the same
 * file is unit-tested in plain Node (scripts/test-webpush.mjs) and used by the /alerts page.
 */

export interface WebPerson {
  id: number;
  token: string;
  name: string;
  villageId: number;
  villageName: string;
  language: string;
}

export const WEB_PERSON_KEY = "minchu-web-person";

export function parseWebPerson(raw: string): WebPerson | null {
  try {
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<WebPerson>;
    if (typeof p.id !== "number" || typeof p.token !== "string" || !p.token.includes(".")) return null;
    return { id: p.id, token: p.token, name: p.name ?? "", villageId: Number(p.villageId) || 0, villageName: p.villageName ?? "", language: p.language ?? "kn" };
  } catch {
    return null;
  }
}

/** The VAPID public key arrives as base64url; pushManager.subscribe wants the raw bytes. */
export function urlBase64ToUint8Array(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(buf: ArrayBuffer | Uint8Array | null | undefined): string {
  if (!buf) return "";
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Exactly what POST /api/webpush/subscribe expects, built from a browser PushSubscription. */
export function subscriptionBody(sub: { endpoint: string; getKey(name: "p256dh" | "auth"): ArrayBuffer | null }, userAgent = "") {
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: bytesToBase64Url(sub.getKey("p256dh")), auth: bytesToBase64Url(sub.getKey("auth")) },
    user_agent: userAgent.slice(0, 200),
  };
}

export function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

export interface PushEnv {
  secure: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  ios: boolean;
  standalone: boolean;
  permission: "default" | "granted" | "denied" | "unsupported";
  browser: "chrome" | "firefox" | "safari" | "edge" | "samsung" | "other";
}

/** What this browser can do. Pass the globals in so it can be tested without a browser. */
export function detectEnv(w: {
  isSecureContext?: boolean;
  navigator?: { userAgent?: string; platform?: string; maxTouchPoints?: number; standalone?: boolean; serviceWorker?: unknown };
  PushManager?: unknown;
  Notification?: { permission?: string };
  matchMedia?: (q: string) => { matches: boolean };
}): PushEnv {
  const nav = w.navigator ?? {};
  const ua = nav.userAgent ?? "";
  const ios = /iPad|iPhone|iPod/.test(ua) || (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  const standalone = !!nav.standalone || !!w.matchMedia?.("(display-mode: standalone)").matches;
  const perm = w.Notification?.permission;
  const browser: PushEnv["browser"] = /SamsungBrowser/.test(ua) ? "samsung" : /Edg\//.test(ua) ? "edge" : /Firefox|FxiOS/.test(ua) ? "firefox" : /CriOS|Chrome/.test(ua) ? "chrome" : /Safari/.test(ua) ? "safari" : "other";
  return {
    secure: !!w.isSecureContext,
    serviceWorker: !!nav.serviceWorker,
    pushManager: !!w.PushManager,
    notification: !!w.Notification,
    ios,
    standalone,
    permission: perm === "granted" || perm === "denied" || perm === "default" ? perm : "unsupported",
    browser,
  };
}

/** Why the flow cannot start here (null = it can). Ordered by what the person can actually fix. */
export function blocker(env: PushEnv): { code: "insecure" | "ios-install" | "unsupported"; text: string } | null {
  if (!env.secure) return { code: "insecure", text: "Browser alerts need a secure (https) page. Open the https address of this site." };
  if (env.ios && !env.standalone)
    return {
      code: "ios-install",
      text: "On iPhone and iPad, browser alerts only work for a web app added to the Home Screen (iOS 16.4 or newer). Tap the Share button in Safari, choose Add to Home Screen, then open Minchu from the Home Screen icon and come back to this page.",
    };
  if (!env.serviceWorker || !env.pushManager || !env.notification) return { code: "unsupported", text: "This browser cannot receive web push notifications. Try Chrome on Android, or use the Telegram bot or the Android app instead." };
  return null;
}

export function deniedHint(env: PushEnv): string {
  switch (env.browser) {
    case "chrome":
    case "edge":
      return "Notifications are blocked for this site. Tap the lock (or tune) icon next to the address, choose Permissions or Site settings, set Notifications to Allow, then reload this page.";
    case "firefox":
      return "Notifications are blocked for this site. Tap the lock icon next to the address, open Permissions, clear the Notifications block, then reload.";
    case "samsung":
      return "Notifications are blocked for this site. Open the browser menu, Settings, Sites and downloads, Notifications, and allow this site, then reload.";
    case "safari":
      return "Notifications are blocked for this web app. Open the phone's Settings, find Minchu (or Safari), open Notifications and allow them, then reopen the app.";
    default:
      return "Notifications are blocked for this site. Allow them in the browser's site settings, then reload this page.";
  }
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  detail: string;
}

/** One call to the engine with the person's sign-in code (Bearer). Never throws; network failure is status 0. */
export async function pushApi<T = Record<string, unknown>>(base: string, path: string, opts: { method?: string; token?: string; body?: unknown } = {}, fetchImpl: typeof fetch = fetch): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  try {
    const res = await fetchImpl(`${base}${path}`, { method: opts.method ?? "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), cache: "no-store" });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* no body */
    }
    const detail = res.ok ? "" : typeof (json as { detail?: unknown })?.detail === "string" ? (json as { detail: string }).detail : res.statusText;
    return { ok: res.ok, status: res.status, data: res.ok ? (json as T) : null, detail };
  } catch {
    return { ok: false, status: 0, data: null, detail: "Cannot reach the Minchu server. Check your internet and try again." };
  }
}
