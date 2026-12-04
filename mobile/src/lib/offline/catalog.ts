/** Bundled village + message data. The data is injected (see data.ts) so this file stays pure. */

export interface VillageRec {
  id: number;
  name: string;
  kn: string;
  taluk: string;
  taluk_kn: string;
  district: string;
  lat: number;
  lon: number;
  pop: number;
  shelter: { kind: string; name: string; name_kn: string; lat: number; lon: number; distance_m: number; bearing: number } | null;
  st: { kn: string; en: string };
}

let villages: VillageRec[] = [];
let templates: Record<string, Record<string, string>> = {};
let byId = new Map<number, VillageRec>();

export function setCatalog(v: VillageRec[], t: Record<string, Record<string, string>>) {
  villages = v;
  templates = t;
  byId = new Map(v.map((x) => [x.id, x]));
}

export const villageCount = () => villages.length;
export const getVillage = (id: number) => byId.get(id) ?? null;

/** A village by exact name if present, else the closest one to the given point. */
export function nearestVillage(lat: number, lon: number, named?: string): VillageRec | null {
  if (named) {
    const hit = villages.find((v) => v.name.toLowerCase() === named.toLowerCase());
    if (hit) return hit;
  }
  let best: VillageRec | null = null;
  let bd = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const v of villages) {
    const d = (v.lat - lat) ** 2 + ((v.lon - lon) * k) ** 2;
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  return best;
}

/** The closest villages to a point with their distance in km (works with no internet: the list is bundled). */
export function nearestVillages(lat: number, lon: number, n = 5): { v: VillageRec; km: number }[] {
  const k = Math.cos((lat * Math.PI) / 180);
  const R = 111.2; // km per degree of latitude
  return villages
    .map((v) => ({ v, km: Math.sqrt((v.lat - lat) ** 2 + ((v.lon - lon) * k) ** 2) * R }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}

/** Search by English or Kannada name or taluk; prefix matches rank first. */
export function searchVillages(q: string, limit = 8): VillageRec[] {
  const raw = q.trim();
  const term = raw.toLowerCase();
  if (term.length < 1) return [];
  const scored: { v: VillageRec; s: number }[] = [];
  for (const v of villages) {
    const n = v.name.toLowerCase();
    let s = -1;
    if (n.startsWith(term) || v.kn.startsWith(raw)) s = 0;
    else if (n.split(/[\s-]+/).some((w) => w.startsWith(term))) s = 1;
    else if (n.includes(term) || v.kn.includes(raw)) s = 2;
    else if (v.taluk.toLowerCase().startsWith(term) || v.taluk_kn.startsWith(raw)) s = 3;
    if (s >= 0) scored.push({ v, s });
  }
  scored.sort((a, b) => a.s - b.s || b.v.pop - a.v.pop);
  return scored.slice(0, limit).map((x) => x.v);
}

/** Fill an alert template, falling back to English if the language is missing. */
export function fillTemplate(kind: string, lang: string, vars: Record<string, string | number> = {}): string {
  const t = templates[kind] ?? {};
  const raw = t[lang] ?? t.en ?? "";
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}
