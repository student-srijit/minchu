"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Cpu, ExternalLink, RadioTower } from "lucide-react";
import { api } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { LEVELS } from "@/lib/format";
import type { Level } from "@/lib/types";
import { LevelBadge, Panel, Pill } from "@/components/ui";

interface BeaconRow {
  id: string;
  village_id: number;
  village: string;
  village_kn: string;
  taluk: string;
  level: string;
  is_virtual: boolean;
  last_seen: string | null;
  battery: number | null;
  firmware: string;
}

export default function BeaconList() {
  const [rows, setRows] = useState<BeaconRow[]>([]);
  const live = useEngine((s) => s.snapshot?.beacons);
  useEffect(() => {
    api.get<BeaconRow[]>("/api/beacons").then(setRows).catch(() => {});
  }, []);
  const levelOf = (id: string) => (live?.find((b) => b.id === id)?.level ?? rows.find((r) => r.id === id)?.level ?? "clear") as Level;
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {rows.map((b) => {
          const lvl = levelOf(b.id);
          const color = lvl === "clear" ? "#2a3646" : LEVELS[lvl]?.color;
          return (
            <Link key={b.id} href={`/beacon/view?id=${encodeURIComponent(b.id)}`} className="group flex items-center gap-4 rounded-2xl border border-line bg-panel p-4 transition-colors hover:border-line-2 hover:bg-panel-2">
              <span className="size-10 shrink-0 rotate-45 rounded-md border-2 border-[#0a0e13]" style={{ background: color, boxShadow: lvl === "clear" ? "none" : `0 0 24px ${color}` }} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted">{b.id}</span>
                  {b.is_virtual ? <Pill>virtual</Pill> : <Pill tone="good">ESP32 online</Pill>}
                </div>
                <div className="truncate font-semibold">
                  {b.village} <span className="font-kn text-sm font-normal text-faint">{b.village_kn}</span>
                </div>
                <div className="text-xs text-faint">{b.taluk} taluk</div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <LevelBadge level={lvl} />
                <ExternalLink className="size-3.5 text-faint opacity-0 group-hover:opacity-100" />
              </div>
            </Link>
          );
        })}
      </div>
      <Panel kicker="Hardware" title={<span className="inline-flex items-center gap-1.5"><Cpu className="size-4 text-bolt" /> Build a ₹400 beacon</span>}>
        <ol className="list-decimal space-y-2 pl-4 text-sm text-muted">
          <li>ESP32 dev board (₹300), a 12 V piezo siren via a transistor, red/amber/green LEDs (or a WS2812 ring), and a solar charge board for off-grid villages.</li>
          <li>
            Flash <code className="rounded bg-panel-3 px-1 font-mono text-xs">firmware/beacon/beacon.ino</code> with your Wi-Fi details, the engine URL and a beacon ID (e.g. <code className="font-mono text-xs">BCN-DEMO</code>).
          </li>
          <li>The beacon polls <code className="font-mono text-xs">/api/beacons/&lt;id&gt;/state</code> every 3 s (or subscribes over MQTT) and sends a heartbeat with its battery level.</li>
          <li>Red fast blink + siren = lightning now. Orange slow blink = coming within 30 min. Amber steady = watch. Green = all clear.</li>
        </ol>
        <div className="mt-4 rounded-lg bg-panel-2 p-3 text-xs text-faint">
          <RadioTower className="mb-1 size-4 text-bolt" />
          No hardware at the demo? Open any beacon page full-screen on a spare phone or laptop: it lights up and sounds the siren exactly like the device.
        </div>
      </Panel>
    </div>
  );
}
