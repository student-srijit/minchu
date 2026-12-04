import { ENGINE_URL, api, ApiError } from "@/lib/api";
import { pushApi } from "@/lib/webpush";

/** Every status an individual can have in an incident. Reported and verified are different things on purpose. */
export type StatusLabel = "UNCONFIRMED" | "SELF_REPORTED_SAFE" | "REPORTED_SAFE_BY_ACCOUNT_HOLDER" | "NEED_HELP" | "VOLUNTEER_VERIFIED_SAFE" | "VOLUNTEER_VERIFIED_NEEDS_HELP";

export interface Status {
  label: StatusLabel;
  status: "safe" | "help" | "unconfirmed";
  verification: string | null;
  source: string | null;
  reported_by_person_id: number | null;
  at: string | null;
  note: string;
  reported_label: string | null;
  verified_label: string | null;
  records: number;
}

export interface Dependant {
  id: number;
  seq: number | null;
  name: string;
  age: number | null;
  dob: string | null;
  relationship: string;
  phone_access: string;
  notes: string;
  active: boolean;
  status: Status;
}

export interface Incident {
  alert_id: number;
  level: string;
  status: string;
  village_id: number;
  village: string | null;
  ts: string;
}

export interface HouseholdView {
  owner: { id: number; name: string; role: string; village_id: number; phone: string; status: Status };
  incident: Incident | null;
  dependants: Dependant[];
}

export interface Individual {
  kind: "holder" | "dependant";
  id: number;
  name: string;
  age?: number | null;
  relationship?: string;
  phone_access?: string;
  notes?: string;
  status: Status;
}

export interface HouseholdRow {
  owner_id: number;
  owner_name: string;
  owner_phone: string;
  language: string;
  dependants_count: number;
  unresolved: boolean;
  people: Individual[];
}

export interface VillageHouseholds {
  village_id: number;
  incident: Incident | null;
  counts: { households: number; individuals: number; unconfirmed: number; need_help: number; safe: number; unresolved_households: number };
  households: HouseholdRow[];
}

export interface IndividualsSummary {
  scope: { district: string | null; taluk: string | null; village_id: number | null };
  totals: { registered_villagers: number; dependants: number; people_covered: number };
  incident: {
    villages_with_incident: number;
    individuals_in_incident: number;
    self_reported_safe: number;
    reported_safe_by_household: number;
    need_help: number;
    unconfirmed: number;
    verified_safe: number;
    verified_needs_help: number;
  };
  level: "district" | "taluk" | "village" | "household";
  groups: ({ name: string; village_id: number | null; registered_villagers: number; dependants: number; people_covered: number } & Record<string, number | string | null>)[];
  unresolved_households: { owner_id: number; owner_name: string; village_id: number; village: string | null; dependants: number; unresolved: { name: string; kind: string; status: StatusLabel }[] }[];
  households?: HouseholdRow[];
}

export const STATUS_UI: Record<StatusLabel, { text: string; kn: string; tone: "good" | "bad" | "warn" | "info" | "neutral"; how: string }> = {
  UNCONFIRMED: { text: "Not confirmed", kn: "ದೃಢಪಟ್ಟಿಲ್ಲ", tone: "warn", how: "Nobody has said anything yet" },
  SELF_REPORTED_SAFE: { text: "Safe (said so themselves)", kn: "ಸುರಕ್ಷಿತ (ಸ್ವತಃ)", tone: "good", how: "Self-reported" },
  REPORTED_SAFE_BY_ACCOUNT_HOLDER: { text: "Safe (reported by family)", kn: "ಸುರಕ್ಷಿತ (ಕುಟುಂಬದ ವರದಿ)", tone: "info", how: "Reported by the account holder, not independently checked" },
  NEED_HELP: { text: "Needs help", kn: "ಸಹಾಯ ಬೇಕು", tone: "bad", how: "Reported, not yet checked by a volunteer" },
  VOLUNTEER_VERIFIED_SAFE: { text: "Safe (checked by volunteer)", kn: "ಸುರಕ್ಷಿತ (ಸ್ವಯಂಸೇವಕರು ಪರಿಶೀಲಿಸಿದರು)", tone: "good", how: "A volunteer checked in person" },
  VOLUNTEER_VERIFIED_NEEDS_HELP: { text: "Needs help (checked by volunteer)", kn: "ಸಹಾಯ ಬೇಕು (ಪರಿಶೀಲಿಸಲಾಗಿದೆ)", tone: "bad", how: "A volunteer checked in person" },
};

export const RELATIONSHIPS = ["child", "parent", "grandparent", "spouse", "sibling", "relative", "other"] as const;
export const PHONE_ACCESS = [
  { key: "none", label: "No phone" },
  { key: "basic", label: "Basic phone" },
  { key: "smartphone", label: "Smartphone" },
] as const;

export interface Result<T> {
  ok: boolean;
  status: number;
  data: T | null;
  detail: string;
}

export type Who = { token?: string; operator?: boolean };

/** One call to the engine as a signed-in person (Bearer code) or as the operator (the saved operator token). */
export async function call<T>(who: Who, path: string, method = "GET", body?: unknown): Promise<Result<T>> {
  if (who.operator) {
    try {
      const data = method === "GET" ? await api.get<T>(path) : method === "POST" ? await api.post<T>(path, body) : method === "PATCH" ? await api.patch<T>(path, body ?? {}) : await api.del<T>(path);
      return { ok: true, status: 200, data, detail: "" };
    } catch (e) {
      if (e instanceof ApiError) return { ok: false, status: e.status, data: null, detail: e.message };
      return { ok: false, status: 0, data: null, detail: "Cannot reach the Minchu server. Check your internet and try again." };
    }
  }
  return pushApi<T>(ENGINE_URL, path, { method, token: who.token, body }) as Promise<Result<T>>;
}

export const ago = (iso: string | null): string => {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso.endsWith("Z") ? iso : iso + "Z").getTime()) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export function sourceLine(s: Status): string {
  if (s.label === "UNCONFIRMED") return "No response yet";
  const by = s.verification === "volunteer_verified" ? "Volunteer" : s.verification === "household_reported" ? "Account holder" : "Self";
  const via = s.source && s.source !== "volunteer" ? ` via ${s.source}` : "";
  return `${by}${via}${s.at ? ` · ${ago(s.at)}` : ""}`;
}
