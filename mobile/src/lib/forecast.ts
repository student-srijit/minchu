import { ApiError, api } from "./api";
import { C } from "./theme";

/**
 * The "field safety clock": a 24-hour lightning-risk forecast for the person's village, from the engine's
 * /api/forecast (Open-Meteo, MET Norway as a fallback). It is a weather-MODEL forecast, never observed lightning.
 * This file has no native imports so the same logic runs in Node tests.
 */

export type RiskLevel = "low" | "moderate" | "high" | "severe";

export interface ForecastHour {
  /** wall-clock time in India (IST), "YYYY-MM-DDTHH:00" */
  time_ist: string;
  risk: number;
  level: RiskLevel;
  thunder: boolean;
  cape: number | null;
  precip_mm: number | null;
  temp_c: number | null;
  gust_kmh: number | null;
}

export interface Forecast {
  village_id: number;
  village?: string;
  source: string;
  generated_at: string;
  basis?: string;
  hours: ForecastHour[];
  summary: {
    peak: { time_ist: string; risk: number; level: RiskLevel } | null;
    safe_until: string | null;
    best_window: { start: string; end: string } | null;
    leave_field_by: string | null;
    text: Record<string, string>;
  };
}

const LEVELS: RiskLevel[] = ["low", "moderate", "high", "severe"];
const IST_MS = 5.5 * 3600 * 1000;

/** How old a forecast may be before the card says it "may be out of date". */
export const STALE_AFTER_MIN = 60;

/** Colour, a glyph and words for each level, so no level is told by colour alone. */
export const LEVEL_INFO: Record<RiskLevel, { en: string; kn: string; glyph: string; color: string }> = {
  low: { en: "Low", kn: "ಕಡಿಮೆ", glyph: "○", color: C.good },
  moderate: { en: "Moderate", kn: "ಮಧ್ಯಮ", glyph: "◔", color: C.watch },
  high: { en: "High", kn: "ಹೆಚ್ಚು", glyph: "◑", color: C.warn },
  severe: { en: "Severe", kn: "ತೀವ್ರ", glyph: "●", color: C.danger },
};

export function isForecast(x: unknown): x is Forecast {
  const f = x as Forecast | null;
  return !!f && Array.isArray(f.hours) && f.hours.every((h) => h && typeof h.time_ist === "string" && LEVELS.includes(h.level) && typeof h.risk === "number") && !!f.summary && typeof f.summary === "object" && typeof f.generated_at === "string";
}

/** Fetch (or, with no internet, read the saved copy of) the forecast for a village. Throws ApiError. */
export async function fetchForecast(villageId: number): Promise<Forecast> {
  const f = await api.get<unknown>(`/api/forecast?village_id=${villageId}`);
  if (!isForecast(f)) throw new ApiError(502, "The forecast came back in an unexpected form");
  return f;
}

// ------------------------------------------------------------------ time (India wall-clock, whatever the phone's zone)

/** "YYYY-MM-DDTHH:MM[:SS]" as India time, or any ISO string that names its own zone, to epoch milliseconds. */
export function parseIst(t: string): number {
  if (/(Z|[+-]\d\d:?\d\d)$/.test(t)) return Date.parse(t);
  const full = t.length === 13 ? `${t}:00:00` : t.length === 16 ? `${t}:00` : t;
  return Date.parse(`${full}Z`) - IST_MS;
}

export const hhmm = (ms: number) => new Date(ms + IST_MS).toISOString().slice(11, 16);
export const hourOf = (t: string) => t.slice(11, 13);

/** Hours that have not ended yet (a saved forecast keeps its old hours; they are dropped as time passes). */
export function upcoming(f: Forecast, now = Date.now()): ForecastHour[] {
  return f.hours.filter((h) => parseIst(h.time_ist) + 3600e3 > now);
}

export function ageMinutes(f: Forecast, now = Date.now()): number {
  return Math.max(0, Math.round((now - parseIst(f.generated_at)) / 60000));
}

export const isStale = (f: Forecast, now = Date.now()) => ageMinutes(f, now) > STALE_AFTER_MIN;
export const savedAt = (f: Forecast) => hhmm(parseIst(f.generated_at));

// ------------------------------------------------------------------ the sentence people act on

type Lang = "kn" | "hi" | "te" | "en";
const pick = (lang: string): Lang => (lang === "kn" || lang === "hi" || lang === "te" ? lang : "en");

const LINES = {
  indoors: {
    en: "Lightning risk is high right now. Stay indoors.",
    kn: "ಈಗ ಮಿಂಚಿನ ಅಪಾಯ ಹೆಚ್ಚು. ಒಳಗೇ ಇರಿ.",
    hi: "अभी बिजली का खतरा ज़्यादा है। घर के अंदर रहें।",
    te: "ఇప్పుడు పిడుగు ప్రమాదం ఎక్కువగా ఉంది. లోపలే ఉండండి.",
  },
  leave: {
    en: (t: string) => `Be out of the field by ${t}`,
    kn: (t: string) => `${t}ರ ಒಳಗೆ ಹೊಲದಿಂದ ಹೊರಗೆ ಬನ್ನಿ`,
    hi: (t: string) => `${t} तक खेत से बाहर आ जाएँ`,
    te: (t: string) => `${t} లోపు పొలం నుండి బయటకు రండి`,
  },
  window: {
    en: (a: string, b: string) => `Best time to work: ${a}–${b}`,
    kn: (a: string, b: string) => `ಕೆಲಸಕ್ಕೆ ಒಳ್ಳೆಯ ಸಮಯ: ${a}–${b}`,
    hi: (a: string, b: string) => `काम के लिए सबसे अच्छा समय: ${a}–${b}`,
    te: (a: string, b: string) => `పనికి మంచి సమయం: ${a}–${b}`,
  },
  calm: {
    en: "No lightning expected in the next 24 hours.",
    kn: "ಮುಂದಿನ 24 ಗಂಟೆಗಳಲ್ಲಿ ಮಿಂಚಿನ ನಿರೀಕ್ಷೆ ಇಲ್ಲ.",
    hi: "अगले 24 घंटों में बिजली की आशंका नहीं है।",
    te: "రాబోయే 24 గంటల్లో పిడుగుల సూచన లేదు.",
  },
};

export type BigKind = "indoors" | "leave" | "window" | "calm" | "none";

/**
 * The one line that matters most. Safety first: if the current hour is already high-risk it says stay
 * indoors; otherwise "be out of the field by ..." when a risky hour is coming; otherwise the best time to work.
 */
export function bigLine(f: Forecast, lang: string, now = Date.now()): { kind: BigKind; text: string } {
  const l = pick(lang);
  const hours = upcoming(f, now);
  const first = hours[0];
  if (first && (first.level === "high" || first.level === "severe")) return { kind: "indoors", text: LINES.indoors[l] };
  const s = f.summary;
  if (s.leave_field_by) return { kind: "leave", text: LINES.leave[l](s.leave_field_by) };
  if (s.best_window) return { kind: "window", text: LINES.window[l](s.best_window.start, s.best_window.end) };
  if (hours.length && hours.every((h) => h.level === "low")) return { kind: "calm", text: LINES.calm[l] };
  return { kind: "none", text: "" };
}

/** The sentence from the engine in the person's language (English if that language is missing). */
export const sentence = (f: Forecast, lang: string) => (f.summary.text?.[lang] || f.summary.text?.en || "").trim();

/** What is read aloud: the big line, then the engine's sentence (without repeating it). */
export function spokenText(f: Forecast, lang: string, now = Date.now()): string {
  const big = bigLine(f, lang, now).text;
  const s = sentence(f, lang);
  return [big, s && s !== big ? s : ""].filter(Boolean).join(". ").replace(/\.\./g, ".");
}

/** One hour in words, for the detail line under the bars (technical terms stay in English). */
export function describeHour(h: ForecastHour): string {
  const info = LEVEL_INFO[h.level];
  const parts = [`${hourOf(h.time_ist)}:00`, `${info.en} ${info.kn}`];
  if (h.thunder) parts.push("thunderstorm");
  if (h.cape != null) parts.push(`CAPE ${Math.round(h.cape)} J/kg`);
  if (h.precip_mm != null) parts.push(`rain ${h.precip_mm} mm`);
  if (h.gust_kmh != null) parts.push(`gust ${Math.round(h.gust_kmh)} km/h`);
  return parts.join(" · ");
}

/** A short, honest reason when no forecast can be shown. */
export function forecastError(e: unknown): string {
  const s = e instanceof ApiError ? e.status : -1;
  if (s === 0) return "No internet, and no forecast is saved on this phone yet. ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ.";
  if (s === 503) return "The weather services are not answering. Try again in a few minutes. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.";
  if (s === 404) return "No forecast for this village.";
  return "The forecast is not available right now. ಈಗ ಲಭ್ಯವಿಲ್ಲ.";
}
