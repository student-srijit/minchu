import type { Level } from "./types";

/** Alert levels use the fixed status palette and always ship with an icon + label. */
export const LEVELS: Record<Level, { label: string; kn: string; color: string; ink: string; icon: string; rank: number }> = {
  clear: { label: "Clear", kn: "ಸುರಕ್ಷಿತ", color: "#3b4a5e", ink: "#e6edf5", icon: "○", rank: 0 },
  watch: { label: "Watch", kn: "ಮುನ್ಸೂಚನೆ", color: "#fbb315", ink: "#1b1300", icon: "◔", rank: 1 },
  warning: { label: "Warning", kn: "ಎಚ್ಚರಿಕೆ", color: "#f18a59", ink: "#1f0c02", icon: "◑", rank: 2 },
  danger: { label: "Danger", kn: "ಅಪಾಯ", color: "#dc3c3d", ink: "#ffffff", icon: "●", rank: 3 },
  all_clear: { label: "All clear", kn: "ಅಪಾಯ ಕಳೆದಿದೆ", color: "#0aac23", ink: "#ffffff", icon: "✓", rank: 0 },
};

export const LEVEL_BY_CODE: Level[] = ["clear", "watch", "warning", "danger"];

export const STATUS_META: Record<string, { label: string; tone: "good" | "bad" | "warn" | "neutral" | "info" }> = {
  queued: { label: "Queued", tone: "neutral" },
  ringing: { label: "Ringing", tone: "info" },
  delivered: { label: "Delivered", tone: "info" },
  answered: { label: "Answered", tone: "warn" },
  confirmed: { label: "Safe", tone: "good" },
  help: { label: "Needs help", tone: "bad" },
  no_answer: { label: "No answer", tone: "warn" },
  failed: { label: "Failed", tone: "bad" },
};

export const LANG_LABEL: Record<string, string> = { kn: "ಕನ್ನಡ", hi: "हिंदी", te: "తెలుగు", en: "English" };

export const CHANNEL_LABEL: Record<string, string> = {
  voice: "Voice (dev simulator)",
  sms: "SMS",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  app: "Minchu app",
};

export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (Math.abs(n) >= 10_000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
  return n.toLocaleString("en-IN");
}

export function full(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  return n.toLocaleString("en-IN");
}

export function pct(part: number, whole: number): string {
  if (!whole) return "–";
  return `${Math.round((100 * part) / whole)}%`;
}

export function clock(iso: string | undefined | null): string {
  if (!iso) return "--:--";
  const d = new Date(iso);
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export function hm(iso: string | undefined | null): string {
  if (!iso) return "--:--";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function dateTime(iso: string | undefined | null): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function etaText(eta: number | null | undefined): string {
  if (eta === null || eta === undefined) return "now";
  if (eta <= 0) return "now";
  return `${Math.round(eta)} min`;
}

export const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export function compass(deg: number): string {
  return COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

export function wmo(code: number | null | undefined): string {
  if (code === null || code === undefined) return "–";
  if (code === 0) return "Clear";
  if (code <= 3) return "Partly cloudy";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorm";
}

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
