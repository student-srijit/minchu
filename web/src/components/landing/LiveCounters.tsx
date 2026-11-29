"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { compact, full } from "@/lib/format";

interface Cov {
  coverage: { villages: number; villages_with_shelter: number; population: number; registered: number; beacons: number };
  history: { storms: number; alerts: number };
}

export default function LiveCounters() {
  const [s, setS] = useState<Cov | null>(null);
  useEffect(() => {
    api.get<Cov>("/api/stats").then(setS).catch(() => {});
  }, []);
  const items = [
    { v: s ? full(s.coverage.villages) : "1,490", l: "real villages mapped", s: "Raichur · Yadgir · Koppal" },
    { v: s ? full(s.coverage.villages_with_shelter) : "–", l: "with a named shelter", s: "school · clinic · panchayat" },
    { v: s ? compact(s.coverage.population) : "–", l: "people in the pilot area", s: "estimated" },
    { v: s ? full(s.coverage.beacons) : "–", l: "village beacons", s: "₹400 ESP32 sirens" },
  ];
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-4">
      {items.map((it) => (
        <div key={it.l} className="bg-panel px-5 py-5">
          <div className="tnum font-display text-3xl font-bold text-text">{it.v}</div>
          <div className="mt-1 text-sm text-muted">{it.l}</div>
          <div className="text-[11px] text-faint">{it.s}</div>
        </div>
      ))}
    </div>
  );
}
