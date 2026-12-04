"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";
import { ENGINE_URL } from "@/lib/api";
import { getFix, type Fix } from "@/lib/geo";
import { writeLocal } from "@/lib/localStore";
import { WEB_PERSON_KEY, pushApi, type WebPerson } from "@/lib/webpush";
import type { SavedVillage } from "@/lib/forecast";
import VillageSearch from "@/components/VillageSearch";
import { Button, Panel } from "@/components/ui";

interface Near extends SavedVillage {
  distance_km: number;
}

/** Where I live: update it from my location, or choose another village. Moving takes my family with me. */
export default function ChangeVillage({ person, onMoved }: { person: WebPerson; onMoved: () => void }) {
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function move(v: SavedVillage, fix: Fix | null, confirmOther = false) {
    setBusy(true);
    const r = await pushApi<{ village?: string; location_verified: boolean | null }>(ENGINE_URL, "/api/me/village", {
      method: "PATCH",
      token: person.token,
      body: { village_id: v.id, ...(fix ? { lat: fix.lat, lon: fix.lon } : {}), confirm_other: confirmOther },
    });
    setBusy(false);
    if (r.status === 409 && !confirmOther) {
      if (window.confirm(`${r.detail}\n\nPress OK only if you mean another place.`)) return void move(v, fix, true);
      return;
    }
    if (!r.ok || !r.data) return setMsg(r.detail || "That did not work.");
    writeLocal(WEB_PERSON_KEY, JSON.stringify({ ...person, villageId: v.id, villageName: r.data.village ?? v.name } satisfies WebPerson));
    setMsg(`Your village is now ${r.data.village ?? v.name}.${r.data.location_verified ? " Location verified." : ""}`);
    setPicking(false);
    onMoved();
  }

  async function fromLocation() {
    setMsg("");
    const fix = await getFix(10000, 60000);
    if (!fix) return setMsg("Location is off or not available. Allow it in the browser, or choose a village below.");
    const r = await pushApi<Near[]>(ENGINE_URL, `/api/nearby-villages?lat=${fix.lat}&lon=${fix.lon}&limit=1`);
    const best = r.data?.[0];
    if (!best) return setMsg("No village found near you.");
    if (best.id === person.villageId) return setMsg(`You are already registered for ${best.name} (${best.distance_km} km from you). Location verified.`);
    if (window.confirm(`Move to ${best.name}? It is the village nearest to you (${best.distance_km} km). Your family members move with you.`)) void move(best, fix);
  }

  async function choose(v: SavedVillage) {
    if (v.id === person.villageId) return setMsg("That is already your village.");
    void move(v, await getFix(6000, 5 * 60000)); // if the phone knows where it is, the server checks the distance
  }

  return (
    <Panel title="My village" kicker="Where I live · ನನ್ನ ಊರು">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <MapPin className="size-4 text-bolt" aria-hidden /> {person.villageName || "Not set"}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button onClick={fromLocation} disabled={busy}>
          Update from my location
        </Button>
        <Button onClick={() => setPicking((p) => !p)}>{picking ? "Close" : "Choose another village"}</Button>
      </div>
      {picking && (
        <div className="mt-3">
          <VillageSearch onPick={choose} />
        </div>
      )}
      {msg && (
        <p role="status" aria-live="polite" className="mt-2 text-sm text-muted">
          {msg}
        </p>
      )}
      <p className="mt-2 text-xs text-faint">If you are more than 20 km from the village you pick, you are asked to confirm. Your family members move with you.</p>
    </Panel>
  );
}
