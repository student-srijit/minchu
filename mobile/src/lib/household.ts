import { api } from "./api";

/** The same six statuses as the engine. "Reported" (said by a person) and "verified" (a volunteer checked) stay apart. */
export type StatusLabel = "UNCONFIRMED" | "SELF_REPORTED_SAFE" | "REPORTED_SAFE_BY_ACCOUNT_HOLDER" | "NEED_HELP" | "VOLUNTEER_VERIFIED_SAFE" | "VOLUNTEER_VERIFIED_NEEDS_HELP";

export interface Status {
  label: StatusLabel;
  status: "safe" | "help" | "unconfirmed";
  verification: string | null;
  source: string | null;
  at: string | null;
}

export interface Dependant {
  id: number;
  seq: number | null;
  name: string;
  age: number | null;
  relationship: string;
  phone_access: string;
  notes: string;
  status: Status;
}

export interface Incident {
  alert_id: number;
  level: string;
  status: string;
  village: string | null;
}

export interface HouseholdView {
  owner: { id: number; name: string; status: Status };
  incident: Incident | null;
  dependants: Dependant[];
}

export interface Individual {
  kind: "holder" | "dependant";
  id: number;
  name: string;
  age?: number | null;
  relationship?: string;
  status: Status;
}

export interface HouseholdRow {
  owner_id: number;
  owner_name: string;
  owner_phone: string;
  dependants_count: number;
  unresolved: boolean;
  people: Individual[];
}

export interface VillageHouseholds {
  incident: Incident | null;
  counts: { households: number; individuals: number; unconfirmed: number; need_help: number; safe: number; unresolved_households: number };
  households: HouseholdRow[];
}

export const RELATIONSHIPS = ["child", "parent", "grandparent", "spouse", "sibling", "relative", "other"] as const;
export const PHONE_ACCESS = [
  { key: "none", label: "No phone", kn: "ಫೋನ್ ಇಲ್ಲ" },
  { key: "basic", label: "Basic phone", kn: "ಸಾಧಾರಣ ಫೋನ್" },
  { key: "smartphone", label: "Smartphone", kn: "ಸ್ಮಾರ್ಟ್‌ಫೋನ್" },
] as const;

export const STATUS_UI: Record<StatusLabel, { en: string; kn: string; tone: "good" | "bad" | "warn" | "info" }> = {
  UNCONFIRMED: { en: "Not confirmed", kn: "ದೃಢಪಟ್ಟಿಲ್ಲ", tone: "warn" },
  SELF_REPORTED_SAFE: { en: "Safe (said so themselves)", kn: "ಸುರಕ್ಷಿತ (ಸ್ವತಃ)", tone: "good" },
  REPORTED_SAFE_BY_ACCOUNT_HOLDER: { en: "Safe (reported by family)", kn: "ಸುರಕ್ಷಿತ (ಕುಟುಂಬದ ವರದಿ)", tone: "info" },
  NEED_HELP: { en: "Needs help", kn: "ಸಹಾಯ ಬೇಕು", tone: "bad" },
  VOLUNTEER_VERIFIED_SAFE: { en: "Safe (checked by volunteer)", kn: "ಸುರಕ್ಷಿತ (ಪರಿಶೀಲಿಸಲಾಗಿದೆ)", tone: "good" },
  VOLUNTEER_VERIFIED_NEEDS_HELP: { en: "Needs help (checked)", kn: "ಸಹಾಯ ಬೇಕು (ಪರಿಶೀಲಿಸಲಾಗಿದೆ)", tone: "bad" },
};

export interface DependantInput {
  name: string;
  age_years: number;
  relationship: string;
  phone_access: string;
  notes: string;
}

export const household = {
  mine: () => api.get<HouseholdView>("/api/me/household"),
  add: (d: DependantInput) => api.post<Dependant>("/api/me/dependants", d),
  edit: (id: number, d: Partial<DependantInput>) => api.patch<Dependant>(`/api/me/dependants/${id}`, d),
  remove: (id: number, confirm: boolean) => api.del<{ ok: boolean }>(`/api/me/dependants/${id}?confirm=${confirm ? "true" : "false"}`),
  /** One person at a time: "self" is the account holder, a number is a dependant. Queued offline like every safety answer. */
  report: (subject: "self" | number, status: "safe" | "help", fix?: { lat: number; lon: number; accuracy: number | null } | null) =>
    api.post<{ ok?: boolean; queued?: boolean; request_id?: number | null }>("/api/me/safety", { subject, status, ...(fix ? { lat: fix.lat, lon: fix.lon, accuracy_m: fix.accuracy ?? undefined } : {}) }),
  familySafe: (ids: number[]) => api.post<{ ok?: boolean; queued?: boolean }>("/api/me/safety/family", { ids }),
  // volunteer
  village: (villageId: number, status = "") => api.get<VillageHouseholds>(`/api/households?village_id=${villageId}&status=${status}`),
  verify: (kind: "person" | "dependant", id: number, status: "safe" | "help", note: string) =>
    api.post<{ ok?: boolean }>(kind === "dependant" ? `/api/dependants/${id}/verify` : `/api/people/${id}/verify`, { status, note }),
  note: (kind: "person" | "dependant", id: number, noteKind: "note" | "assistance" | "escalation", text: string) => api.post<{ ok?: boolean }>("/api/field-notes", { subject_type: kind, subject_id: id, kind: noteKind, text }),
};

export const ageText = (d: { age: number | null }) => (d.age === null ? "age not given" : `${d.age} years`);
