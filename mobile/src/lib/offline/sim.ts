/**
 * On-device storm simulator for demo / no-server mode.
 *
 * One thunderstorm cell approaches the village head-on from the west-south-west,
 * passes overhead and leaves. Levels follow the same rules as the engine:
 *   watch   ETA <= 60 min      warning  ETA <= 30 min
 *   danger  a strike within 10 km in the last 10 min
 *   all clear after 30 quiet minutes (the 30-30 rule)
 * Pure TypeScript (no React Native imports) so it can be tested in plain Node.
 */

export type SimLevel = "clear" | "watch" | "warning" | "danger";
export type Stage = "start" | "watch" | "warning" | "danger" | "all_clear";

export interface SimCell {
  id: string;
  lat: number;
  lon: number;
  radius_km: number;
  intensity: number;
  heading: number;
  speed_kmh: number;
  forecast: [number, number, number][];
}

export interface SimEvent {
  kind: "watch" | "warning" | "danger" | "all_clear" | "strike";
  t: number;
  eta?: number | null;
  km?: number;
  /** compass bearing from the village to the cell / strike */
  from?: number;
}

export interface SimState {
  t: number;
  level: SimLevel;
  alertedLevel: SimLevel;
  eta: number | null;
  cells: SimCell[];
  strikesNearby: number;
  cleared: boolean;
}

const KM_PER_DEG = 111.32;
const RANK: Record<SimLevel, number> = { clear: 0, watch: 1, warning: 2, danger: 3 };

/** Small deterministic PRNG so a demo run is repeatable. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function offsetLatLon(lat: number, lon: number, bearingDeg: number, km: number): [number, number] {
  const b = (bearingDeg * Math.PI) / 180;
  const dLat = (Math.cos(b) * km) / KM_PER_DEG;
  const dLon = (Math.sin(b) * km) / (KM_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return [lat + dLat, lon + dLon];
}

export class StormSim {
  readonly lat: number;
  readonly lon: number;
  readonly fromBearing: number;
  readonly heading: number;
  readonly speed = 36;
  readonly startKm = 46;
  t = 0;
  level: SimLevel = "clear";
  alerted: SimLevel = "clear";
  cleared = false;
  /** how many times the storm was restarted (lets callers reset their own state) */
  resets = 0;
  strikes: { t: number; km: number; bearing: number }[] = [];
  private rnd: () => number;
  private seed: number;
  private fired = { watch: false, warning: false, danger: false };
  private lastNear = -Infinity;
  private everDanger = false;
  private lastStrikeEvent = -99;

  constructor(lat: number, lon: number, seed = 7, fromBearing = 250) {
    this.lat = lat;
    this.lon = lon;
    this.seed = seed;
    this.fromBearing = fromBearing;
    this.heading = (fromBearing + 180) % 360;
    this.rnd = mulberry32(seed);
    this.advance(0.01);
  }

  reset() {
    this.resets += 1;
    this.t = 0;
    this.level = "clear";
    this.alerted = "clear";
    this.cleared = false;
    this.strikes = [];
    this.fired = { watch: false, warning: false, danger: false };
    this.lastNear = -Infinity;
    this.everDanger = false;
    this.lastStrikeEvent = -99;
    this.rnd = mulberry32(this.seed);
    this.advance(0.01);
  }

  /** Distance along the track from the closest approach (negative = still approaching). */
  private along(t = this.t) {
    return -this.startKm + (this.speed * t) / 60;
  }

  private intensityAt(s: number) {
    if (s < -20) return 0.55 + 0.45 * ((s + this.startKm) / (this.startKm - 20));
    if (s <= 10) return 1;
    return Math.max(0.15, 1 - (s - 10) / 40);
  }

  cell(): SimCell {
    const s = this.along();
    const inten = this.intensityAt(s);
    const [lat, lon] = offsetLatLon(this.lat, this.lon, this.heading, s);
    const forecast: [number, number, number][] = [15, 30, 45, 60].map((m) => {
      const [fl, fo] = offsetLatLon(this.lat, this.lon, this.heading, s + (this.speed * m) / 60);
      return [fl, fo, m];
    });
    return { id: "demo-1", lat, lon, radius_km: 7 + 4 * inten, intensity: inten, heading: this.heading, speed_kmh: this.speed, forecast };
  }

  /** Advance the storm by `dt` simulated minutes; returns the events that fired. */
  advance(dt: number): SimEvent[] {
    const events: SimEvent[] = [];
    let left = dt;
    while (left > 1e-9) {
      const step = Math.min(0.25, left);
      left -= step;
      this.t += step;
      this.sampleStrikes(step, events);
      this.updateLevel(events);
    }
    return events;
  }

  private sampleStrikes(step: number, events: SimEvent[]) {
    const s = this.along();
    const d = Math.abs(s);
    const inten = this.intensityAt(s);
    const lambda = 16 * inten * Math.max(0, 1 - d / 28) * step;
    let n = 0;
    if (lambda > 0) {
      const limit = Math.exp(-lambda);
      let p = 1;
      do {
        n++;
        p *= this.rnd();
      } while (p > limit && n < 12);
      n -= 1;
    }
    const radius = 7 + 4 * inten;
    const cellBearing = s < 0 ? this.fromBearing : this.heading;
    for (let i = 0; i < n; i++) {
      const km = Math.max(0.4, d + (this.rnd() * 2 - 1) * radius * 0.8);
      const bearing = (cellBearing + (this.rnd() * 50 - 25) + 360) % 360;
      this.strikes.push({ t: this.t, km, bearing });
      if (km <= 10) this.lastNear = this.t;
      if (km <= 9 && this.t - this.lastStrikeEvent >= 3) {
        this.lastStrikeEvent = this.t;
        events.push({ kind: "strike", t: this.t, km, from: bearing });
      }
    }
    if (this.strikes.length > 400) this.strikes = this.strikes.slice(-200);
  }

  private etaNow(): number | null {
    const s = this.along();
    if (s >= 0) return null;
    const r = 7 + 4 * this.intensityAt(s);
    return Math.max(0, ((Math.abs(s) - 0.5 * r) / this.speed) * 60);
  }

  private updateLevel(events: SimEvent[]) {
    const eta = this.etaNow();
    const near = this.t - this.lastNear <= 10;
    let L: SimLevel = "clear";
    if (near) L = "danger";
    else if (eta !== null && eta <= 30) L = "warning";
    else if (eta !== null && eta <= 60) L = "watch";
    if (near) this.everDanger = true;
    if (this.everDanger && L !== "danger" && this.t - this.lastNear < 30) L = "warning";
    if (this.everDanger && !this.cleared && L !== "danger" && this.t - this.lastNear >= 30) {
      this.cleared = true;
      this.alerted = "clear";
      this.level = "clear";
      events.push({ kind: "all_clear", t: this.t });
      return;
    }
    if (this.cleared) L = "clear";
    this.level = L;
    const km = Math.abs(this.along());
    if (RANK[L] >= 1 && !this.fired.watch) {
      this.fired.watch = true;
      events.push({ kind: "watch", t: this.t, eta, km, from: this.fromBearing });
    }
    if (RANK[L] >= 2 && !this.fired.warning) {
      this.fired.warning = true;
      events.push({ kind: "warning", t: this.t, eta, km, from: this.fromBearing });
    }
    if (RANK[L] >= 3 && !this.fired.danger) {
      this.fired.danger = true;
      events.push({ kind: "danger", t: this.t, eta: 0, km });
    }
    if (RANK[L] > RANK[this.alerted]) this.alerted = L;
  }

  /** Jump to a stage (for presenting). Returns the events that fire on arrival. */
  jump(stage: Stage): SimEvent[] {
    if (stage === "start") {
      this.reset();
      return [];
    }
    const target: Record<Exclude<Stage, "start">, number> = { watch: 9, warning: 39, danger: 50, all_clear: 106 };
    const t = target[stage];
    if (this.cleared || t < this.t - 0.5) this.reset();
    // earlier stages count as already announced when we skip ahead
    this.fired.watch = stage !== "watch";
    this.fired.warning = stage === "danger" || stage === "all_clear";
    this.fired.danger = stage === "all_clear";
    this.t = t;
    if (stage === "danger" || stage === "all_clear") {
      this.everDanger = true;
      this.lastNear = stage === "danger" ? t : t - 31;
      if (stage === "danger") this.strikes.push({ t, km: 6, bearing: this.fromBearing });
    }
    const events: SimEvent[] = [];
    this.updateLevel(events);
    return events;
  }

  state(): SimState {
    const recent = this.strikes.filter((x) => this.t - x.t <= 10 && x.km <= 15).length;
    const eta = this.level === "clear" ? null : this.level === "danger" ? 0 : this.etaNow();
    const cells = this.cleared || this.along() > 70 ? [] : [this.cell()];
    return { t: this.t, level: this.level, alertedLevel: this.alerted, eta, cells, strikesNearby: recent, cleared: this.cleared };
  }
}
