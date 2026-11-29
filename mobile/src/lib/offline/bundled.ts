/** Offline answers built from the REAL data bundled in the app (OSM villages + shelters, Kannada templates). */
import type { VillageDetail } from "../api";
import { fillTemplate, getVillage } from "./catalog";

/** Village info straight from the bundled data (used when the cloud is unreachable). */
export function bundledVillage(id: number): VillageDetail | null {
  const v = getVillage(id);
  if (!v) return null;
  return {
    id: v.id,
    name: v.name,
    name_kn: v.kn,
    taluk: v.taluk,
    district: v.district,
    lat: v.lat,
    lon: v.lon,
    population: v.pop,
    shelter: v.shelter,
    shelter_text: { kn: v.st.kn, en: v.st.en },
    registered: 0,
    people: {},
    state: null,
  };
}

/** The confirmation shown when "I'm safe" / "I need help" is saved on the phone while offline. */
export function localReply(digit: "1" | "2", lang = "kn"): string {
  return fillTemplate(digit === "1" ? "confirm_safe" : "confirm_help", lang);
}
