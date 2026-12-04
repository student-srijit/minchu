export type Level = "clear" | "watch" | "warning" | "danger" | "all_clear";

export interface CellT {
  id: string;
  lat: number;
  lon: number;
  radius_km: number;
  intensity: number;
  heading: number;
  speed_kmh: number;
  age_min: number;
  source: string;
  track: [number, number][];
  forecast: [number, number, number][];
}

export interface StrikeT {
  id: number;
  lat: number;
  lon: number;
  age_s: number;
  ka: number;
  pol: string;
  cell: string;
}

/** [village_id, current_level_code, eta_min, alerted_level_code, alert_id] */
export type LevelRow = [number, number, number | null, number, number | null];

export interface LiveStats {
  villages: { watch: number; warning: number; danger: number; alerted: number };
  population_at_risk: number;
  people: { alerted: number; reached: number; safe: number; help: number; pending: number; escalated: number };
  median_confirm_min: number | null;
  strikes: { total: number; last_10min: number };
  cells: number;
  queue: number;
}

export interface ScenarioT {
  id: string;
  name: string;
  name_kn: string;
  description: string;
  focus: [number, number, number];
  duration_min: number;
  cells: number;
  running?: boolean;
  elapsed_min?: number;
  /** 'replay' = a reconstruction of a real past storm day from the storm-history dataset (model-derived); 'simulation' = a hand-written scenario. */
  kind?: "replay" | "simulation";
  /** replays only: the day being replayed (YYYY-MM-DD) */
  date?: string;
  /** replays only: the taluks with thunder (names, or just how many) */
  taluks?: string[] | number;
  /** replays only: the busiest hour (IST), as 16 or "16:00" */
  peak_hour?: number | string;
  real_data?: boolean;
}

export interface Snapshot {
  type: "snapshot";
  t: string;
  mode: "sim" | "live";
  speed: number;
  scenario: ScenarioT | null;
  storm_id: number | null;
  cells: CellT[];
  strikes: StrikeT[];
  levels: LevelRow[];
  stats: LiveStats;
  beacons: { id: string; village_id: number; level: string }[];
  live: { updated_at: string | null; error: string; points: number } | null;
  clients: number;
}

export interface GridT {
  lat_min: number;
  lon_min: number;
  step: number;
  rows: number;
  cols: number;
  values: number[];
}

export interface EventT {
  ts: string;
  kind: string;
  severity: "info" | "low" | "medium" | "high" | "critical" | "ok";
  text: string;
  village_id: number | null;
  data: Record<string, unknown>;
}

export interface WeatherT {
  name: string;
  name_kn: string;
  temp_c: number | null;
  humidity: number | null;
  weather_code: number | null;
  cape: number | null;
  wind_kmh: number | null;
  wind_dir: number | null;
  precip_mm: number | null;
  risk: number;
}

export interface TimelinePoint {
  t: string;
  alerted: number;
  safe: number;
  help: number;
  pending: number;
  villages: number;
  strikes: number;
}

export interface VillageLite {
  id: number;
  name: string;
  name_kn: string;
  lat: number;
  lon: number;
  taluk: string;
  district: string;
  population: number;
  place: string;
}

export interface Shelter {
  kind: string;
  name: string;
  name_kn: string;
  lat: number;
  lon: number;
  distance_m: number;
  bearing: number;
}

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
  telegram: boolean;
  app: boolean;
  is_synthetic: boolean;
  is_demo: boolean;
  notes: string;
  village?: string;
  village_kn?: string;
  taluk?: string;
}

export interface VillageDetail extends VillageLite {
  taluk_kn: string;
  district_kn: string;
  population_estimated: boolean;
  shelter: Shelter | null;
  people: Record<string, number>;
  registered: number;
  alerts: AlertT[];
  beacons: { id: string; level: string; is_virtual: boolean; last_seen: string | null }[];
  volunteers: Person[];
  state: { level: Level; alert_level: Level; eta_min: number | null; cell: string; distance_km: number | null; alert_id: number | null } | null;
  shelter_text: Record<string, string>;
}

export interface AlertT {
  id: number;
  village_id: number;
  level: Level;
  cell_id: string;
  eta_min: number | null;
  distance_km: number | null;
  ts: string;
  status: string;
  cleared_at: string | null;
  message_kn: string;
  message_en: string;
  ai_generated: boolean;
  storm_id: number | null;
  village?: string;
  village_kn?: string;
  taluk?: string;
  delivery_status?: Record<string, number>;
}

export interface DeliveryT {
  id: number;
  alert_id: number;
  person_id: number;
  village_id: number;
  kind: string;
  channel: string;
  provider: string;
  status: string;
  attempts: number;
  digit: string | null;
  language: string;
  text: string;
  audio_url: string | null;
  error: string;
  created_at: string;
  updated_at: string;
  responded_at: string | null;
  escalated: boolean;
  resolved_by: string | null;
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

export interface Integration {
  enabled: boolean;
  label: string;
  kind: "data" | "ai" | "channel";
  /** every integration Minchu uses is free except the optional Twilio demo-call trial (free: false, trial: true) */
  free?: boolean;
  /** the optional Twilio trial: demo calls to approved numbers only */
  trial?: boolean;
  demo_numbers?: number;
  /** database only: false means registrations vanish when the engine restarts */
  persistent?: boolean;
  detail?: string;
  env?: string;
  webhooks?: boolean;
  error?: string;
}

export interface EngineConfig {
  mode: "sim" | "live";
  /** true in sim mode: a rehearsal with a simulated storm; messages to real people are labelled DRILL */
  drill: boolean;
  /** true only when fake demo/synthetic people were seeded (development); never in a live deployment */
  demo_data: boolean;
  speed: number;
  scenarios: ScenarioT[];
  integrations: Record<string, Integration>;
  telegram_bot: string | null;
  demo_person_id: number | null;
  demo_volunteer_id: number | null;
  thresholds: Record<string, number>;
  bbox: [number, number, number, number];
  public_base_url: string | null;
  admin_protected: boolean;
}

export interface StormT {
  id: number;
  title: string;
  scenario: string;
  mode: string;
  started_at: string;
  ended_at: string | null;
  stats: Record<string, unknown>;
  summary_md: string;
  ai_generated: boolean;
}

// ---------- Field safety clock (GET /api/forecast) ----------
export type ForecastLevel = "low" | "moderate" | "high" | "severe";

export interface ForecastHour {
  /** 'YYYY-MM-DDTHH:00' in Indian Standard Time */
  time_ist: string;
  /** 0..1 */
  risk: number;
  level: ForecastLevel;
  thunder: boolean;
  cape: number | null;
  precip_mm: number | null;
  temp_c: number | null;
  gust_kmh: number | null;
}

export interface ForecastT {
  village_id: number;
  village: string;
  source: string;
  generated_at: string;
  basis: string;
  hours: ForecastHour[];
  summary: {
    peak: { time_ist: string; risk: number; level: ForecastLevel } | null;
    safe_until: string | null;
    best_window: { start: string; end: string } | null;
    leave_field_by: string | null;
    text: Record<string, string>;
  };
}

// ---------- Citizen ground truth (GET /api/ground) ----------
export interface GroundReport {
  id: number;
  /** strike | damage | injury (injury positions are rounded to about 1 km by the engine) */
  kind: string;
  lat: number;
  lon: number;
  village_id: number | null;
  village: string | null;
  ts: string;
}

export interface GroundCluster {
  lat: number;
  lon: number;
  count: number;
  kind: string;
  first_ts: string;
  last_ts: string;
  villages: string[];
  /** true when the cluster lies near a storm cell the engine is tracking */
  matches_cell: boolean;
  nearest_cell_km: number | null;
}

export interface GroundT {
  generated_at: string;
  minutes: number;
  reports: GroundReport[];
  clusters: GroundCluster[];
  stats: { strike_reports: number; people_reporting: number; confirmed_clusters: number };
}

