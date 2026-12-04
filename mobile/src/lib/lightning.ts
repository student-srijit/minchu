import { ApiError, api } from "./api";
import { distanceKm } from "./geo";

/**
 * "I saw lightning": a one-tap report (kind "strike") that lands on the command centre's map and is
 * checked against the forecast storm. Who and where the reporter's village is comes from their sign-in code,
 * so the app sends only the kind, an optional note and, if allowed, a coarse location.
 * No native imports here, so it also runs in Node tests.
 */

export interface Coords {
  lat: number;
  lon: number;
}

export interface LightningResult {
  /** saved on the phone and sent when the network is back */
  queued: boolean;
  /** how many people near here have reported lightning, when the server can tell (otherwise null) */
  nearby: number | null;
}

/** ~1 km: enough to place the report on the map, too coarse to find a person. */
const coarse = (n: number) => Math.round(n * 100) / 100;

const asCount = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.floor(v) : null);

/** Read a count of nearby reporters from the report's own reply, if the server includes one. */
export function nearbyFromReply(res: unknown): number | null {
  const r = (res ?? {}) as Record<string, unknown>;
  for (const k of ["people_nearby", "nearby_reports", "nearby", "confirmed_by", "reporters_nearby"]) {
    const n = asCount(r[k]);
    if (n) return n;
  }
  return null;
}

interface GroundCluster {
  lat: number;
  lon: number;
  count: number;
  last_ts?: string;
  villages?: string[];
}

/**
 * Best effort: ask the public ground-truth feed how many people reported near here. Only a figure of 2 or more is
 * worth saying (1 is the person themselves). Any failure just means no figure.
 */
export async function nearbyFromGround(coords: Coords | null, villageName?: string | null): Promise<number | null> {
  try {
    const g = await api.get<{ clusters?: GroundCluster[] }>("/api/ground?minutes=60");
    let best = 0;
    for (const c of g.clusters ?? []) {
      const near = coords ? distanceKm(coords.lat, coords.lon, c.lat, c.lon) <= 15 : !!villageName && (c.villages ?? []).some((v) => v.toLowerCase() === villageName.toLowerCase());
      if (near && typeof c.count === "number") best = Math.max(best, c.count);
    }
    return best >= 2 ? best : null;
  } catch {
    return null;
  }
}

export async function sendLightningReport(opts: { note?: string; coords?: Coords | null; villageName?: string | null }): Promise<LightningResult> {
  const body: Record<string, unknown> = { kind: "strike" };
  const note = (opts.note ?? "").trim().slice(0, 300);
  if (note) body.note = note;
  if (opts.coords) {
    body.lat = coarse(opts.coords.lat);
    body.lon = coarse(opts.coords.lon);
  }
  const res = await api.post<{ queued?: boolean }>("/api/reports", body);
  if (res?.queued) return { queued: true, nearby: null };
  const nearby = nearbyFromReply(res) ?? (await nearbyFromGround(opts.coords ?? null, opts.villageName));
  return { queued: false, nearby };
}

/** The message shown after a successful report (English first, then Kannada). */
export function thanksText(r: LightningResult): string {
  if (r.queued) return "Saved on this phone. It will be sent when you are online. ಫೋನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ.";
  if (r.nearby) return `Thank you. ${r.nearby} people near you have reported lightning. ಧನ್ಯವಾದ. ನಿಮ್ಮ ಹತ್ತಿರ ${r.nearby} ಜನ ವರದಿ ಮಾಡಿದ್ದಾರೆ.`;
  return "Thank you. Your report is on the map. ಧನ್ಯವಾದ.";
}

export function reportError(e: unknown): string {
  const s = e instanceof ApiError ? e.status : -1;
  if (s === 429) return "You have sent several reports already. Please wait a little. ಸ್ವಲ್ಪ ಕಾಯಿರಿ.";
  if (s === 401) return "Please sign in again to send reports. ಮತ್ತೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.";
  return e instanceof Error && e.message ? e.message : "The report could not be sent. Please try again.";
}
