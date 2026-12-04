import type { ScenarioT } from "./types";

/** A replay reconstructs a real past storm day from the storm-history dataset. Hand-written scenarios have no kind. */
export const isReplay = (s: ScenarioT | null | undefined): s is ScenarioT => !!s && s.kind === "replay";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 'YYYY-MM-DD' -> '26 Jul 2026' (no time-zone maths: the date is already a calendar date) */
export function niceDate(d: string | undefined): string {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : (d ?? "");
}

function peakText(p: number | string | undefined): string {
  if (p === undefined || p === null || p === "") return "";
  if (typeof p === "number") return `peak ${String(p).padStart(2, "0")}:00`;
  return /^\d{1,2}$/.test(p) ? `peak ${p.padStart(2, "0")}:00` : `peak ${p}`;
}

/** '26 Jul 2026 · 7 taluks · peak 16:00' from whatever the engine provides; missing parts are left out, never invented. */
export function replayMeta(s: ScenarioT): string {
  const n = Array.isArray(s.taluks) ? s.taluks.length : typeof s.taluks === "number" ? s.taluks : 0;
  return [niceDate(s.date), n ? `${n} taluk${n === 1 ? "" : "s"}` : "", peakText(s.peak_hour)].filter(Boolean).join(" · ");
}

export const REPLAY_NOTE = "Reconstruction from model data, not observed strikes.";

export function groupScenarios(list: ScenarioT[]): { replays: ScenarioT[]; handWritten: ScenarioT[] } {
  return { replays: list.filter((s) => isReplay(s)), handWritten: list.filter((s) => !isReplay(s)) };
}
