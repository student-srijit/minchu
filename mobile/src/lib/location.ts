import * as Location from "expo-location";
import type { VillageRec } from "./offline/catalog";
import type { VillageHit } from "./api";

export interface Fix {
  lat: number;
  lon: number;
  accuracy: number | null;
}

/** Ask for location (the system shows its own prompt the first time). Never throws. */
export async function askPermission(): Promise<"granted" | "denied"> {
  try {
    const cur = await Location.getForegroundPermissionsAsync();
    if (cur.granted) return "granted";
    const r = await Location.requestForegroundPermissionsAsync();
    return r.granted ? "granted" : "denied";
  } catch {
    return "denied";
  }
}

export async function hasPermission(): Promise<boolean> {
  try {
    return (await Location.getForegroundPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/** A position: the last known one when it is fresh (instant), otherwise a new reading, giving up after `timeoutMs`. */
export async function getFix(timeoutMs = 8000, maxAgeMs = 2 * 60 * 1000): Promise<Fix | null> {
  try {
    if (!(await hasPermission())) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: maxAgeMs });
    const pos =
      last ??
      (await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))]));
    return pos ? { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null } : null;
  } catch {
    return null;
  }
}

export const toHit = (v: VillageRec): VillageHit => ({ id: v.id, name: v.name, name_kn: v.kn, taluk: v.taluk, district: v.district, lat: v.lat, lon: v.lon, population: v.pop });

/** Registering for a village this far from where the phone is gets a warning (the engine uses the same 20 km). */
export const FAR_KM = 20;
