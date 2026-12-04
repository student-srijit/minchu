"use client";

import { BadgeCheck, Users } from "lucide-react";
import type { GroundState } from "@/lib/ground";
import { GROUND_MINUTES } from "@/lib/ground";
import { Panel } from "@/components/ui";

const hours = GROUND_MINUTES / 60;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

/** Small chip on the map: how many people are reporting lightning, and how many clusters match a tracked storm. */
export function GroundChip({ ground }: { ground: GroundState }) {
  if (ground.unavailable || !ground.loaded) return null;
  const s = ground.data?.stats;
  const none = !s || s.strike_reports === 0;
  return (
    <div className="pointer-events-auto mt-2 inline-flex items-center gap-2 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-[11px] backdrop-blur" aria-live="polite">
      <span className="inline-flex size-4 items-center justify-center rounded-full bg-[#338ced] text-white" aria-hidden>
        <Users className="size-2.5" />
      </span>
      {none ? (
        <span className="text-muted">No citizen reports in the last {hours} h</span>
      ) : (
        <span className="text-muted">
          <b className="text-text">{s.people_reporting}</b> {s.people_reporting === 1 ? "person" : "people"} reporting lightning
          {s.confirmed_clusters > 0 && (
            <>
              {" · "}
              <b className="text-[#5fdc72]">{s.confirmed_clusters} confirmed</b> near the predicted storm
            </>
          )}
        </span>
      )}
    </div>
  );
}

/** Left-column card: the clusters, with the "confirmed near the predicted storm" badge. Reports are by people, not sensors. */
export function GroundCard({ ground }: { ground: GroundState }) {
  if (ground.unavailable) return null;
  const clusters = ground.data?.clusters ?? [];
  const s = ground.data?.stats;
  return (
    <Panel kicker={`Ground truth · last ${hours} h`} title="Citizen reports">
      {!ground.loaded ? (
        <p className="text-xs text-faint">Loading reports…</p>
      ) : clusters.length === 0 ? (
        <p className="text-xs leading-relaxed text-faint">
          {s && s.strike_reports > 0
            ? `${s.strike_reports} single report${s.strike_reports === 1 ? "" : "s"} so far, not yet enough close together to form a cluster.`
            : "Nobody has reported lightning in the last few hours. When people tap “I saw lightning” in the app, their reports appear here and on the map, and are checked against the storm the engine is tracking."}
        </p>
      ) : (
        <ul className="space-y-2">
          {clusters.slice(0, 5).map((c) => (
            <li key={`${c.lat}-${c.lon}-${c.first_ts}`} className="rounded-lg bg-panel-2 px-2.5 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text">
                  {c.count} {c.count === 1 ? "person" : "people"} · {c.villages.length ? c.villages.slice(0, 2).join(", ") : "this area"}
                </span>
                <span className="tnum font-mono text-faint">
                  {time(c.first_ts)}–{time(c.last_ts)}
                </span>
              </div>
              {c.matches_cell ? (
                <div className="mt-1 inline-flex items-center gap-1 font-semibold text-[#5fdc72]">
                  <BadgeCheck className="size-3.5" /> Confirmed by {c.count} {c.count === 1 ? "person" : "people"} near the predicted storm
                </div>
              ) : (
                <div className="mt-1 text-faint">No tracked storm cell nearby{c.nearest_cell_km != null ? ` (nearest ${Math.round(c.nearest_cell_km)} km)` : ""}</div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[10px] leading-relaxed text-faint">Reported by people, not by a sensor. A cluster is several reports within about 10 km and 30 minutes.</p>
    </Panel>
  );
}
