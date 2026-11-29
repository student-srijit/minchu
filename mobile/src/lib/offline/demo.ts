/**
 * Demo / no-server mode: a tiny in-memory "engine" that runs on the phone.
 *
 *  - `handle()` answers the same REST calls the app makes to the real engine
 *    (villages, people, check-on list, reports, responses), so every screen
 *    works unchanged.
 *  - `demo` runs a StormSim and pushes live updates (level, ETA, radar cells,
 *    alerts, feed lines) to the UI through a sink.
 *
 * Pure TypeScript (no React Native imports) so it can be tested in plain Node.
 */
import type { CheckonItem, Person, VillageDetail, VillageHit } from "../api";
import { fillTemplate, getVillage, nearestVillage, searchVillages, villageCount, type VillageRec } from "./catalog";
import { StormSim, type SimEvent, type SimLevel, type Stage } from "./sim";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const compass = (b: number) => DIRS[Math.round((((b % 360) + 360) % 360) / 45) % 8];

// ---------------------------------------------------------------- world

interface Villager {
  person: Person;
  outcome: "safe" | "help" | "none";
  delay: number;
  status: "pending" | "safe" | "help";
  attempts: number;
  escalated: boolean;
}

interface World {
  people: Person[];
  nextId: number;
  reports: { id: number; kind: string; note: string; village_id: number | null; lat: number | null; lon: number | null }[];
  alertId: number;
  tWarn: number | null;
  villagers: Villager[];
}

let world: World | null = null;

const SEEDS: { name: string; kn: string; role: string; notes: string; at: [number, number, string]; keypad: boolean; channels: string[] }[] = [
  { name: "Ravi Kumar", kn: "ರವಿ ಕುಮಾರ್", role: "volunteer", notes: "Youth club volunteer", at: [15.866, 76.814, "Jawalagera"], keypad: false, channels: ["app", "sms"] },
  { name: "Basamma", kn: "ಬಸಮ್ಮ", role: "farmer", notes: "Cotton farmer, 46. Keypad phone. Works in an open field 6am-2pm.", at: [15.866, 76.814, "Jawalagera"], keypad: true, channels: ["voice", "sms", "app"] },
  { name: "Shantamma", kn: "ಶಾಂತಮ್ಮ", role: "volunteer", notes: "ASHA worker", at: [16.561, 76.868, "Savura"], keypad: false, channels: ["app", "sms"] },
  { name: "Hanumanthappa", kn: "ಹನುಮಂತಪ್ಪ", role: "shepherd", notes: "Shepherd, 52. Grazes sheep on open land all day.", at: [16.561, 76.868, "Savura"], keypad: true, channels: ["voice", "sms", "app"] },
  { name: "Veeresh", kn: "ವೀರೇಶ", role: "volunteer", notes: "School teacher", at: [15.539, 76.326, "Musalapura"], keypad: false, channels: ["app", "sms"] },
  { name: "Gangamma", kn: "ಗಂಗಮ್ಮ", role: "farmer", notes: "Farm labourer, 38. Transplants paddy with a group of 12 women.", at: [15.539, 76.326, "Musalapura"], keypad: true, channels: ["voice", "sms", "app"] },
];

const FILLER: [string, string, string][] = [
  ["Yellamma", "ಯಲ್ಲಮ್ಮ", "farmer"],
  ["Mallikarjun", "ಮಲ್ಲಿಕಾರ್ಜುನ", "labourer"],
  ["Hanamavva", "ಹನಮವ್ವ", "farmer"],
  ["Siddappa", "ಸಿದ್ದಪ್ಪ", "shepherd"],
  ["Lakshmi", "ಲಕ್ಷ್ಮಿ", "labourer"],
  ["Bheemappa", "ಭೀಮಪ್ಪ", "farmer"],
  ["Durgamma", "ದುರ್ಗಮ್ಮ", "farmer"],
];

function withVillage(p: Person, v: VillageRec | null): Person {
  return { ...p, village: v?.name ?? "", village_kn: v?.kn ?? "", taluk: v?.taluk ?? "" };
}

function ensureWorld(): World {
  if (world) return world;
  const people: Person[] = SEEDS.map((s, i) => {
    const v = nearestVillage(s.at[0], s.at[1], s.at[2]);
    return withVillage(
      {
        id: 900001 + i,
        name: s.name,
        name_kn: s.kn,
        phone: "",
        village_id: v?.id ?? 0,
        language: "kn",
        role: s.role,
        channels: s.channels,
        keypad_phone: s.keypad,
        is_synthetic: false,
        is_demo: true,
        notes: s.notes,
      },
      v,
    );
  });
  world = { people, nextId: 910001, reports: [], alertId: 0, tWarn: null, villagers: [] };
  return world;
}

export function resetWorld() {
  world = null;
}

// ---------------------------------------------------------------- REST handler

function parseQuery(qs: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const kv of qs.split("&")) {
    if (!kv) continue;
    const [k, v = ""] = kv.split("=");
    out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " "));
  }
  return out;
}

const toHit = (v: VillageRec): VillageHit => ({ id: v.id, name: v.name, name_kn: v.kn, taluk: v.taluk, district: v.district, lat: v.lat, lon: v.lon, population: v.pop });

function villageDetail(id: number): VillageDetail {
  const w = ensureWorld();
  const v = getVillage(id);
  if (!v) throw new HttpError(404, "Village not found");
  const here = w.people.filter((p) => p.village_id === id);
  const base = Math.max(3, Math.min(14, Math.round(v.pop / 450))) + 1;
  const volunteers = 1 + here.filter((p) => p.role === "volunteer" && !p.is_demo).length + here.filter((p) => p.role === "volunteer" && p.is_demo).length;
  const s = session && session.rec.id === id ? session.sim.state() : null;
  return {
    ...toHit(v),
    shelter: v.shelter,
    shelter_text: { kn: v.st.kn, en: v.st.en },
    registered: base + here.filter((p) => !p.is_demo).length,
    people: { volunteer: volunteers, farmer: Math.max(0, base - 1) },
    state: s ? { level: s.level, alert_level: s.alertedLevel, eta_min: s.eta, alert_id: w.alertId || null } : { level: "clear", alert_level: "clear", eta_min: null, alert_id: null },
  };
}

/** Village info straight from the bundled data (used when the cloud is unreachable). */
export function bundledVillage(id: number): VillageDetail | null {
  const v = getVillage(id);
  if (!v) return null;
  return { ...toHit(v), shelter: v.shelter, shelter_text: { kn: v.st.kn, en: v.st.en }, registered: 0, people: {}, state: null };
}

function checkonFor(volunteerId: number) {
  const w = ensureWorld();
  const me = w.people.find((p) => p.id === volunteerId);
  const vid = me?.village_id ?? session?.rec.id ?? null;
  const v = vid ? getVillage(vid) : null;
  const items: CheckonItem[] = [];
  if (v && w.alertId && session && session.rec.id === v.id) {
    for (const x of w.villagers) {
      if (x.status === "safe") continue;
      const isHelp = x.status === "help";
      items.push({
        alert_id: w.alertId,
        delivery_id: x.person.id,
        person: x.person,
        village: v.name,
        village_kn: v.kn,
        village_id: v.id,
        status: isHelp ? "help" : x.escalated ? "no_answer" : "calling",
        attempts: x.attempts,
        escalated: x.escalated,
        priority: isHelp ? 0 : x.escalated ? 1 : 2,
      });
    }
  }
  items.sort((a, b) => a.priority - b.priority);
  return {
    counts: { help: items.filter((i) => i.status === "help").length, escalated: items.filter((i) => i.escalated && i.status !== "help").length, pending: items.filter((i) => i.status === "calling" || i.status === "no_answer").length },
    items,
  };
}

export function localReply(digit: "1" | "2", lang = "kn"): string {
  return fillTemplate(digit === "1" ? "confirm_safe" : "confirm_help", lang);
}

/** The REST surface the app uses, answered locally. */
export async function handle(method: string, fullPath: string, body: unknown): Promise<unknown> {
  const w = ensureWorld();
  const [path, qs = ""] = fullPath.split("?");
  const q = parseQuery(qs);
  const b = (body ?? {}) as Record<string, unknown>;
  let m: RegExpMatchArray | null;

  if (method === "GET" && path === "/api/health") return { ok: true, villages: villageCount(), mode: "demo" };
  if (method === "GET" && path === "/api/villages/search") return searchVillages(q.q ?? "", Number(q.limit) || 8).map(toHit);
  if (method === "GET" && (m = path.match(/^\/api\/villages\/(\d+)$/))) return villageDetail(Number(m[1]));

  if (method === "GET" && path === "/api/people") {
    let list = w.people.slice();
    if (q.role) list = list.filter((p) => p.role === q.role);
    if (q.village_id) list = list.filter((p) => p.village_id === Number(q.village_id));
    if (q.q) list = list.filter((p) => p.name.toLowerCase().includes(q.q.toLowerCase()) || p.name_kn.includes(q.q));
    return { items: list.slice(0, Number(q.limit) || 30), total: list.length };
  }
  if (method === "POST" && path === "/api/people") {
    const v = getVillage(Number(b.village_id));
    if (!v) throw new HttpError(422, "Pick a village");
    const p = withVillage(
      {
        id: w.nextId++,
        name: String(b.name ?? "").trim() || "Villager",
        name_kn: String(b.name_kn ?? ""),
        phone: String(b.phone ?? ""),
        village_id: v.id,
        language: String(b.language ?? "kn"),
        role: String(b.role ?? "farmer"),
        channels: (b.channels as string[]) ?? ["app"],
        keypad_phone: !!b.keypad_phone,
        is_synthetic: false,
        is_demo: false,
        notes: String(b.notes ?? ""),
      },
      v,
    );
    w.people.push(p);
    return p;
  }
  if ((m = path.match(/^\/api\/people\/(\d+)$/))) {
    const p = w.people.find((x) => x.id === Number(m![1]));
    if (!p) throw new HttpError(404, "Person not found");
    if (method === "PATCH") Object.assign(p, b);
    return { ...p, deliveries: [], village_state: { level: session?.sim.state().level ?? "clear" } };
  }

  if (method === "GET" && path === "/api/checkon") return checkonFor(Number(q.volunteer_id));
  if (method === "POST" && path === "/api/checkon/mark") {
    const x = w.villagers.find((v) => v.person.id === Number(b.person_id));
    if (x) x.status = b.outcome === "help" ? "help" : "safe";
    return { ok: true };
  }
  if (method === "POST" && path === "/api/reports") {
    const id = w.reports.length + 1;
    w.reports.push({ id, kind: String(b.kind), note: String(b.note ?? ""), village_id: (b.village_id as number) ?? null, lat: (b.lat as number) ?? null, lon: (b.lon as number) ?? null });
    session?.sink.event(`Field report: ${String(b.kind).replace("_", " ")}${b.note ? " - " + String(b.note) : ""}`, b.kind === "injury" ? "critical" : "info");
    return { id, ok: true };
  }
  if (method === "POST" && (m = path.match(/^\/api\/deliveries\/(\d+)\/respond$/))) {
    const digit = b.digit === "2" ? "2" : "1";
    const lang = session?.lang ?? "kn";
    const who = w.people.find((p) => p.id === session?.personId)?.name ?? "You";
    session?.sink.event(digit === "1" ? `${who} confirmed safe (app)` : `${who} asked for help (app)`, digit === "1" ? "ok" : "critical");
    if (digit === "2") session?.sink.bump();
    return { ok: true, reply: localReply(digit, lang), audio_url: null };
  }
  if (method === "POST" && path === "/api/push/register") return { ok: true };

  throw new HttpError(404, `Not available in demo mode: ${method} ${path}`);
}

// ---------------------------------------------------------------- live session

export interface DemoSink {
  patch(p: { level: SimLevel; alertedLevel: SimLevel; eta: number | null; cells: ReturnType<StormSim["state"]>["cells"]; strikesNearby: number; alertId: number | null }): void;
  event(text: string, severity: string): void;
  alert(a: { kind: "watch" | "alert" | "all_clear"; level: "watch" | "warning" | "danger" | "all_clear"; text: string; lang: string; deliveryId: number | null }): void;
  bump(): void;
}

interface Session {
  sim: StormSim;
  rec: VillageRec;
  sink: DemoSink;
  mode: "mitra" | "farmer";
  personId: number | null;
  lang: string;
  speed: number;
  paused: boolean;
  seq: number;
  timer: ReturnType<typeof setInterval> | null;
}

let session: Session | null = null;

const ETA_ROUND = (eta: number | null) => Math.max(5, Math.round((eta ?? 0) / 5) * 5);

function startAlert(s: Session, t: number) {
  const w = ensureWorld();
  w.alertId += 1;
  w.tWarn = t;
  const real = w.people.filter((p) => p.village_id === s.rec.id && p.role !== "volunteer" && p.id !== s.personId);
  const pattern: Villager["outcome"][] = ["safe", "none", "safe", "help", "safe", "safe", "safe"];
  const delays = [1.5, 0, 3, 4.5, 6, 2.5, 7.5];
  const people: Person[] = [...real];
  for (let i = 0; people.length < 7; i++) {
    const f = FILLER[i % FILLER.length];
    people.push(withVillage({ id: 700001 + i, name: f[0], name_kn: f[1], phone: `SIM-${700001 + i}`, village_id: s.rec.id, language: "kn", role: f[2], channels: ["voice", "sms"], keypad_phone: i % 3 !== 0, is_synthetic: true, is_demo: false, notes: "" }, s.rec));
  }
  w.villagers = people.slice(0, 7).map((p, i) => ({ person: p, outcome: pattern[i], delay: delays[i], status: "pending", attempts: 1, escalated: false }));
  s.sink.event(`WARNING: calling ${w.villagers.length} registered villagers (voice, SMS, app)`, "high");
}

function tickWorld(s: Session, t: number) {
  const w = ensureWorld();
  if (w.tWarn === null) return;
  let changed = false;
  for (const x of w.villagers) {
    if (x.status !== "pending") continue;
    const since = t - w.tWarn;
    if (x.outcome === "safe" && since >= x.delay) {
      x.status = "safe";
      s.sink.event(`${x.person.name} confirmed safe (pressed 1)`, "ok");
      changed = true;
    } else if (x.outcome === "help" && since >= x.delay) {
      x.status = "help";
      s.sink.event(`${x.person.name} pressed 2: needs help`, "critical");
      changed = true;
    } else {
      const a = Math.min(3, 1 + Math.floor(since / 3));
      if (a !== x.attempts) {
        x.attempts = a;
        changed = true;
      }
      if (x.outcome === "none" && a >= 3 && !x.escalated && since >= 9) {
        x.escalated = true;
        s.sink.event(`${x.person.name} did not answer 3 calls: added to the check-on list`, "medium");
        changed = true;
      }
    }
  }
  if (changed) s.sink.bump();
}

function onEvent(s: Session, e: SimEvent) {
  const lang = s.lang;
  const shelter = lang === "kn" ? s.rec.st.kn : s.rec.st.en;
  if (e.kind === "watch") {
    s.sink.event(`Watch: storm ${Math.round(e.km ?? 0)} km ${compass(e.from ?? 250)}, ETA about ${ETA_ROUND(e.eta ?? 0)} min`, "medium");
    if (s.mode === "mitra") s.sink.alert({ kind: "watch", level: "watch", text: fillTemplate("watch", lang, { village: s.rec.name, eta: ETA_ROUND(e.eta ?? 0) }), lang, deliveryId: null });
  } else if (e.kind === "warning") {
    startAlert(s, e.t);
    s.sink.alert({ kind: "alert", level: "warning", text: fillTemplate("warning", lang, { eta: ETA_ROUND(e.eta ?? 0), shelter }), lang, deliveryId: 880000 + ++s.seq });
    s.sink.bump();
  } else if (e.kind === "danger") {
    s.sink.event("DANGER: lightning within 10 km of the village", "critical");
    s.sink.alert({ kind: "alert", level: "danger", text: fillTemplate("danger", lang, { shelter }), lang, deliveryId: 880000 + ++s.seq });
  } else if (e.kind === "all_clear") {
    s.sink.event("All clear: 30 quiet minutes, no strikes near the village", "ok");
    s.sink.alert({ kind: "all_clear", level: "all_clear", text: fillTemplate("all_clear", lang), lang, deliveryId: null });
    s.sink.bump();
  } else if (e.kind === "strike") {
    s.sink.event(`Lightning strike about ${Math.round(e.km ?? 0)} km ${compass(e.from ?? 250)}`, "low");
  }
}

function push(s: Session) {
  const st = s.sim.state();
  s.sink.patch({ level: st.level, alertedLevel: st.alertedLevel, eta: st.eta, cells: st.cells, strikesNearby: st.strikesNearby, alertId: ensureWorld().alertId || null });
}

export const demo = {
  start(opts: { villageId: number; personId: number | null; mode: "mitra" | "farmer"; lang: string; sink: DemoSink }) {
    demo.stop();
    const rec = getVillage(opts.villageId);
    if (!rec) return;
    const w = ensureWorld();
    w.alertId = 0;
    w.tWarn = null;
    w.villagers = [];
    const s: Session = { sim: new StormSim(rec.lat, rec.lon), rec, sink: opts.sink, mode: opts.mode, personId: opts.personId, lang: opts.lang || "kn", speed: 1, paused: false, seq: 0, timer: null };
    session = s;
    s.sim.advance(4);
    push(s);
    s.timer = setInterval(() => {
      if (s.paused) return;
      for (const e of s.sim.advance(s.speed)) onEvent(s, e);
      tickWorld(s, s.sim.t);
      push(s);
    }, 1000);
  },
  stop() {
    if (session?.timer) clearInterval(session.timer);
    session = null;
  },
  running: () => !!session,
  setSpeed(x: number) {
    if (session) session.speed = x;
  },
  speed: () => session?.speed ?? 1,
  setPaused(p: boolean) {
    if (session) session.paused = p;
  },
  paused: () => session?.paused ?? false,
  jump(stage: Stage) {
    const s = session;
    if (!s) return;
    const w = ensureWorld();
    const r0 = s.sim.resets;
    const events = s.sim.jump(stage);
    if (s.sim.resets !== r0) {
      w.alertId = 0;
      w.tWarn = null;
      w.villagers = [];
    }
    for (const e of events) onEvent(s, e);
    // jumping to danger/all-clear skips the warning stage: still make sure the check-on list exists
    if ((stage === "danger" || stage === "all_clear") && w.tWarn === null) {
      startAlert(s, s.sim.t - 12);
      tickWorld(s, s.sim.t);
    }
    push(s);
    s.sink.bump();
  },
  restart() {
    demo.jump("start");
    if (session) {
      session.sim.advance(4);
      push(session);
    }
  },
};
