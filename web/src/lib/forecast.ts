import { useMemo } from "react";
import { useLocalString, writeLocal } from "./localStore";
import type { ForecastLevel } from "./types";

/**
 * How a forecast hour is drawn. Colour is never the only signal: every level also has a glyph, a word
 * (English and Kannada) and, in the strip, a bar height that follows the risk value.
 */
export const FC_LEVELS: Record<ForecastLevel, { label: string; kn: string; color: string; ink: string; icon: string; rank: number }> = {
  low: { label: "Low", kn: "ಕಡಿಮೆ", color: "#0aac23", ink: "#ffffff", icon: "○", rank: 0 },
  moderate: { label: "Moderate", kn: "ಮಧ್ಯಮ", color: "#fbb315", ink: "#1b1300", icon: "◔", rank: 1 },
  high: { label: "High", kn: "ಹೆಚ್ಚು", color: "#f18a59", ink: "#1f0c02", icon: "◑", rank: 2 },
  severe: { label: "Severe", kn: "ತೀವ್ರ", color: "#dc3c3d", ink: "#ffffff", icon: "●", rank: 3 },
};

export const FC_ORDER: ForecastLevel[] = ["low", "moderate", "high", "severe"];

const SOURCE_NAME: Record<string, string> = { "open-meteo": "Open-Meteo", "met.no": "MET Norway (no CAPE data)" };
export const sourceName = (s: string) => SOURCE_NAME[s] ?? s;

/** 'YYYY-MM-DDTHH:00' (IST) -> 'HH' */
export const hourPart = (t: string) => t.slice(11, 13);
/** 'YYYY-MM-DDTHH:00' -> 'YYYY-MM-DD' */
export const datePart = (t: string) => t.slice(0, 10);

const LANG_KEY = "minchu-clock-lang";
const VILLAGE_KEY = "minchu-clock-village";
const LANGS = ["kn", "hi", "te", "en"];

/** Everything in localStorage is a per-viewer convenience: reads and writes never throw. */
export function loadLang(): string {
  try {
    const v = window.localStorage.getItem(LANG_KEY);
    return v && LANGS.includes(v) ? v : "kn";
  } catch {
    return "kn";
  }
}

export function saveLang(lang: string) {
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* storage unavailable (private window, blocked site data) */
  }
}

export interface SavedVillage {
  id: number;
  name: string;
  name_kn: string;
  taluk: string;
}

function parseVillage(raw: string): SavedVillage | null {
  try {
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedVillage>;
    return typeof v.id === "number" && typeof v.name === "string" ? { id: v.id, name: v.name, name_kn: v.name_kn ?? "", taluk: v.taluk ?? "" } : null;
  } catch {
    return null;
  }
}

/** The village remembered on this device (null until the browser has read it, and when nothing is saved). */
export function useSavedVillage(): SavedVillage | null {
  const raw = useLocalString(VILLAGE_KEY);
  return useMemo(() => parseVillage(raw), [raw]);
}

export function saveVillage(v: SavedVillage | null) {
  writeLocal(VILLAGE_KEY, v ? JSON.stringify(v) : null);
}

/** Browser speech-synthesis language tags. */
export const SPEECH_LANG: Record<string, string> = { kn: "kn-IN", hi: "hi-IN", te: "te-IN", en: "en-IN" };
