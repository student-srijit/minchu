"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { compact, full, hm } from "@/lib/format";

/** What the engine sees right now. Every number comes from the engine; empty states are stated plainly. */
export default function LiveStatus() {
  const connected = useEngine((s) => s.connected);
  const snap = useEngine((s) => s.snapshot);
  const [registered, setRegistered] = useState<number | null>(null);

  useEffect(() => {
    if (!connected) return;
    api
      .get<{ coverage: { registered_real?: number; registered: number } }>("/api/stats")
      .then((r) => setRegistered(r.coverage.registered_real ?? r.coverage.registered))
      .catch(() => {});
  }, [connected]);

  const mode = snap?.mode;
  const cells = snap?.cells.length ?? null;
  const atRisk = snap ? snap.stats.villages.warning + snap.stats.villages.danger : null;
  const watch = snap?.stats.villages.watch ?? 0;
  const err = snap?.live?.error;

  let headline: string;
  if (!connected || !snap) headline = "Connecting to the live engine… the free server can take up to a minute to wake.";
  else if (mode === "sim") headline = "A drill is running: simulated storm, not real weather.";
  else if (err) headline = "The live weather feed is temporarily unavailable. Retrying automatically.";
  else if (!snap.live?.updated_at) headline = "Fetching live weather for Raichur, Yadgir and Koppal…";
  else if (cells === 0) headline = "No thunderstorm detected over Raichur, Yadgir and Koppal right now.";
  else headline = `${cells} thunderstorm cell${cells === 1 ? "" : "s"} detected right now.`;

  const items = [
    { v: cells === null ? "–" : String(cells), l: "storm cells tracked", s: "from live weather data" },
    { v: atRisk === null ? "–" : String(atRisk), l: "villages under warning", s: `${watch} on watch` },
    { v: registered === null ? "–" : registered === 0 ? "0" : full(registered), l: "people registered", s: registered === 0 ? "be the first: register below" : "real registrations only" },
  ];

  return (
    <div className="mt-7 max-w-xl rounded-2xl border border-line bg-panel/80 p-4 backdrop-blur" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {mode === "sim" ? (
          <span className="rounded-md bg-bolt px-2 py-0.5 text-[11px] font-extrabold tracking-wider text-bolt-ink">DRILL</span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-good/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[#5fdc72]">
            <span className="relative inline-flex size-1.5 rounded-full bg-good">{connected && <span className="absolute inset-0 animate-ping rounded-full bg-good opacity-60" />}</span>
            LIVE
          </span>
        )}
        <span className="text-sm text-[#d3dce7]">{headline}</span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-xl bg-line">
        {items.map((it) => (
          <div key={it.l} className="bg-panel-2 px-3 py-2.5">
            <div className="tnum font-display text-2xl font-bold text-text">{it.v}</div>
            <div className="text-[11px] text-muted">{it.l}</div>
            <div className="text-[10px] text-faint">{it.s}</div>
          </div>
        ))}
      </div>
      {snap?.live?.updated_at && mode === "live" && <p className="mt-2 text-[10px] text-faint">Weather last checked at {hm(snap.live.updated_at)}. {compact(snap.live.points)} grid points.</p>}
    </div>
  );
}
