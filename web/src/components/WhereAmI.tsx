"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import { FAR_KM, getFix, kmBetween, type Fix } from "@/lib/geo";
import type { SavedVillage } from "@/lib/forecast";
import { Button } from "@/components/ui";

interface Near extends SavedVillage {
  distance_km: number;
}

/**
 * Pick the village from the phone's location (the browser asks to allow it), with the nearest villages as one-tap
 * choices, a way to change it, and a clear warning when the chosen village is far from where the phone is.
 * The position is used only to check the distance: the engine keeps the distance, never the position.
 */
export default function WhereAmI({
  village,
  onVillage,
  onFix,
  confirmOther,
  onConfirmOther,
  onBlocked,
}: {
  village: SavedVillage | null;
  onVillage: (v: SavedVillage) => void;
  onFix: (f: Fix | null) => void;
  confirmOther: boolean;
  onConfirmOther: (b: boolean) => void;
  /** Tells the form why it must not submit (the chosen village is far and not confirmed), or null when it may. */
  onBlocked?: (reason: string | null) => void;
}) {
  const [state, setState] = useState<"idle" | "asking" | "done" | "denied">("idle");
  const [fix, setFix] = useState<Fix | null>(null);
  const [near, setNear] = useState<Near[]>([]);
  const [coords, setCoords] = useState<{ id: number; lat: number; lon: number } | null>(null);
  const started = useRef(false);

  async function locate(fresh = false) {
    setState("asking");
    const f = await getFix(10000, fresh ? 0 : 60000); // 'again' means a new reading, not the browser's cached one
    onFix(f);
    setFix(f);
    if (!f) return setState("denied");
    try {
      const list = await api.get<Near[]>(`/api/nearby-villages?lat=${f.lat}&lon=${f.lon}&limit=5`);
      setNear(list);
      setState("done");
      if (list[0]) {
        onVillage(list[0]); // the closest is picked for you: change it below if it is wrong
        onConfirmOther(false);
      }
    } catch {
      setState("denied");
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const t = setTimeout(() => void locate(), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the chosen village's position, to measure how far it is from the phone
  useEffect(() => {
    if (!village || !fix || coords?.id === village.id) return;
    let alive = true;
    api
      .get<{ lat: number; lon: number }>(`/api/villages/${village.id}`)
      .then((v) => alive && setCoords({ id: village.id, lat: v.lat, lon: v.lon }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [village, fix, coords?.id]);

  const km = fix && village && coords?.id === village.id ? kmBetween(fix.lat, fix.lon, coords.lat, coords.lon) : null;
  const far = km !== null && km > FAR_KM;
  const blocked = far && !confirmOther ? `You are about ${Math.round(km!)} km from ${village!.name}. Choose a nearer village, or tick "I am registering for another place".` : null;
  useEffect(() => {
    onBlocked?.(blocked);
  }, [blocked, onBlocked]);

  return (
    <div className="grid gap-2 rounded-xl border border-line bg-panel-2 p-3">
      <div className="flex items-center gap-1.5 text-sm font-semibold">
        <MapPin className="size-4 text-bolt" aria-hidden /> Where are you? <span className="font-kn text-muted">· ನೀವು ಎಲ್ಲಿದ್ದೀರಿ?</span>
      </div>
      {state === "asking" && <p className="text-xs text-muted">Finding your village from your location…</p>}
      {state === "denied" && <p className="text-xs text-muted">Location is off or not available, so search for your village below. You can allow location any time to check it.</p>}
      {state === "done" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Villages nearest to you">
          {near.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => (onVillage(v), onConfirmOther(false))}
              className={`min-h-9 rounded-lg border px-3 text-sm ${village?.id === v.id ? "border-bolt bg-bolt/10 font-semibold" : "border-line-2 text-muted"}`}
            >
              {v.name} · {v.distance_km} km
            </button>
          ))}
        </div>
      )}
      <div>
        <Button size="sm" onClick={() => void locate(true)} disabled={state === "asking"}>
          {state === "done" ? "Use my location again" : "Use my location"}
        </Button>
      </div>
      {far ? (
        <div role="alert" className="grid gap-2 rounded-lg border border-warn bg-warn/10 p-3 text-sm">
          <div className="flex items-center gap-1.5 font-semibold text-warn">
            <TriangleAlert className="size-4" aria-hidden /> You are about {Math.round(km!)} km from {village!.name}
          </div>
          <p className="text-xs text-muted">Alerts are for where you live or work. Choose a nearer village, or confirm that you mean another place (for example, family elsewhere).</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmOther} onChange={(e) => onConfirmOther(e.target.checked)} /> I am registering for another place
          </label>
        </div>
      ) : km !== null ? (
        <p className="text-xs text-good">✓ {village!.name} is {km.toFixed(1)} km from you. Location verified.</p>
      ) : null}
    </div>
  );
}
