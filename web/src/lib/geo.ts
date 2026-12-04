/** Browser location helpers. Everything here is optional: a person who says no can still choose their village by name. */

export interface Fix {
  lat: number;
  lon: number;
  accuracy: number | null;
}

export const FAR_KM = 20; // the engine uses the same limit

export function kmBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** One reading of the phone's position. Asks permission the first time; resolves null if refused, unavailable or too slow. */
export function getFix(timeoutMs = 10000, maxAgeMs = 60000): Promise<Fix | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy ?? null }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: maxAgeMs },
    );
  });
}

/** Read the position every `everyMs` while a help request is open (a fresh reading each time, not a cached one), and call
 * `onFix` with it. Stops itself (calling `onStop`) after three failed readings in a row, e.g. permission was withdrawn.
 * Returns a function that stops it. */
export function watchFix(onFix: (f: Fix) => void, onStop: () => void, everyMs = 15000): () => void {
  let stopped = false;
  let misses = 0;
  const tick = async () => {
    const f = await getFix(10000, 0);
    if (stopped) return;
    if (f) {
      misses = 0;
      onFix(f);
    } else if (++misses >= 3) {
      stopped = true;
      clearInterval(timer);
      onStop();
    }
  };
  const timer = setInterval(() => void tick(), everyMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
