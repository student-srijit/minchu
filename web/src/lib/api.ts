export const ENGINE_URL = (process.env.NEXT_PUBLIC_ENGINE_URL || "http://localhost:8000").replace(/\/$/, "");

export const WS_URL = ENGINE_URL.replace(/^http/, "ws") + "/ws";

const TOKEN_KEY = "minchu-admin-token";

function adminToken(): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(TOKEN_KEY) : null;
  } catch {
    return null;
  }
}

const ADMIN_EVENT = "minchu-admin-change";

/** The operator token saved in this browser (for the WebSocket, which cannot send headers). */
export function getAdminToken(): string | null {
  return adminToken();
}

export function hasAdminToken(): boolean {
  return !!adminToken();
}

export function setAdminToken(token: string) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(ADMIN_EVENT));
}

export function clearAdminToken() {
  setAdminToken("");
}

/** Lets components react when the operator token is saved or removed (this tab or another). */
export function subscribeAdmin(cb: () => void) {
  window.addEventListener(ADMIN_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(ADMIN_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = adminToken();
  if (token) headers["x-minchu-token"] = token;
  const res = await fetch(`${ENGINE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j);
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T,>(path: string) => request<T>("GET", path),
  post: <T,>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T,>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T,>(path: string) => request<T>("DELETE", path),
};

export function audioSrc(path: string | null | undefined): string | null {
  if (!path) return null;
  return path.startsWith("http") ? path : `${ENGINE_URL}${path}`;
}
