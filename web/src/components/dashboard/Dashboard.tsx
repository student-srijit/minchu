"use client";

import { useEffect, useMemo, useState } from "react";
import { Layers, Phone } from "lucide-react";
import Link from "next/link";
import MapView from "@/components/map";
import { useEngine } from "@/lib/store";
import { cx, LEVELS } from "@/lib/format";
import type { Shelter, VillageDetail } from "@/lib/types";
import { useIsAdmin } from "@/lib/config";
import { useGround } from "@/lib/ground";
import Controls, { DrillBanner, SimClock, useConfig } from "./Controls";
import { AtRiskList, BriefCard, CheckonList, EventFeed, KpiPanel, WeatherStrip } from "./Panels";
import VillageDrawer from "./VillageDrawer";
import { GroundCard, GroundChip } from "./GroundPanel";
import { ConnectionDot, Logo } from "@/components/AppShell";

type Tab = "feed" | "risk" | "checkon";

export default function Dashboard() {
  const config = useConfig();
  const [selected, setSelected] = useState<number | null>(null);
  const [shelter, setShelter] = useState<Shelter | null>(null);
  const [tab, setTab] = useState<Tab>("feed");
  const [layers, setLayers] = useState({ grid: true, forecast: true, strikes: true, ground: true, villages: true });
  const ground = useGround(layers.ground);
  const [showLayers, setShowLayers] = useState(false);
  const scenarioId = useEngine((s) => s.snapshot?.scenario?.id ?? null);
  const scenarioName = useEngine((s) => s.snapshot?.scenario?.name ?? null);
  const elapsed = useEngine((s) => s.snapshot?.scenario?.elapsed_min ?? null);
  const duration = useEngine((s) => s.snapshot?.scenario?.duration_min ?? null);
  const mode = useEngine((s) => s.snapshot?.mode);
  const connected = useEngine((s) => s.connected);
  const admin = useIsAdmin();
  const cellCount = useEngine((s) => s.snapshot?.cells.length ?? 0);
  const liveInfo = useEngine((s) => s.snapshot?.live ?? null);
  const [demoVillage, setDemoVillage] = useState<number | null>(null);

  const focus = useMemo<[number, number, number] | null>(() => {
    const sc = config?.scenarios.find((s) => s.id === scenarioId);
    return sc ? sc.focus : null;
  }, [config, scenarioId]);

  useEffect(() => {
    if (!config?.demo_person_id || !admin) return;  // a person's record is operator-only
    import("@/lib/api").then(({ api }) =>
      api
        .get<{ village_id: number }>(`/api/people/${config.demo_person_id}`)
        .then((p) => setDemoVillage(p.village_id))
        .catch(() => {}),
    );
  }, [config?.demo_person_id, admin]);

  const highlight = useMemo(() => (demoVillage && scenarioId === "raichur_squall" ? [demoVillage] : []), [demoVillage, scenarioId]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {/* top bar */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-[#0c1117] px-4 py-2.5">
        <Logo />
        <div className="hidden h-6 w-px bg-line md:block" />
        <SimClock />
        {scenarioName && (
          <div className="hidden min-w-0 items-center gap-2 xl:flex">
            <span className="truncate text-xs text-muted">{scenarioName}</span>
            {elapsed !== null && duration && (
              <div className="h-1 w-24 overflow-hidden rounded-full bg-panel-3">
                <div className="h-full bg-bolt" style={{ width: `${Math.min(100, (100 * elapsed) / (duration + 30))}%` }} />
              </div>
            )}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Controls config={config} />
          {config?.demo_data && (
            <Link href="/phone" target="_blank" className="hidden h-9 items-center gap-1.5 rounded-lg border border-line-2 px-3 text-sm font-semibold hover:bg-panel-3 md:inline-flex">
              <Phone className="size-3.5" /> Phone
            </Link>
          )}
          <nav className="hidden items-center gap-3 pl-2 text-xs text-muted 2xl:flex">
            <Link href="/analytics" className="hover:text-text">Analytics</Link>
            <Link href="/villages" className="hover:text-text">Villages</Link>
            <Link href="/settings" className="hover:text-text">Integrations</Link>
          </nav>
          <ConnectionDot />
        </div>
      </header>
      <DrillBanner />

      <div className="flex min-h-0 flex-1">
        {/* left column */}
        <aside className="hidden w-[330px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-line bg-bg p-3 lg:flex">
          <KpiPanel />
          <GroundCard ground={ground} />
          <BriefCard />
        </aside>

        {/* map */}
        <div className="relative min-w-0 flex-1">
          <MapView
            className="absolute inset-0"
            selectedId={selected}
            onSelect={(id) => setSelected(id)}
            focus={focus}
            shelter={shelter}
            highlightIds={highlight}
            showGrid={layers.grid}
            showForecast={layers.forecast}
            showStrikes={layers.strikes}
            showGround={layers.ground}
            ground={ground.data}
            showVillages={layers.villages}
          />
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex items-start justify-between gap-3">
            <div className="pointer-events-auto max-w-[70%]">
              <WeatherStrip />
              {layers.ground && <GroundChip ground={ground} />}
            </div>
            <div className="pointer-events-auto relative">
              <button onClick={() => setShowLayers((v) => !v)} className="flex items-center gap-1.5 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-xs font-medium backdrop-blur hover:bg-panel-3">
                <Layers className="size-3.5" /> Layers
              </button>
              {showLayers && (
                <div className="absolute right-0 mt-1.5 w-56 space-y-1.5 rounded-lg border border-line bg-panel p-2.5 text-xs shadow-xl">
                  {(
                    [
                      ["grid", "Lightning risk heat"],
                      ["forecast", "60-min threat cones"],
                      ["strikes", "Lightning strikes (model)"],
                      ["ground", "Citizen reports"],
                      ["villages", "Villages"],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))} className="accent-[#ffd23f]" />
                      {label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
          {/* legend */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-lg border border-line bg-panel/90 px-3 py-2 text-[11px] backdrop-blur">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {(["watch", "warning", "danger"] as const).map((l) => (
                <span key={l} className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2.5 rounded-full" style={{ background: LEVELS[l].color }} />
                  <span aria-hidden className="text-faint">{LEVELS[l].icon}</span>
                  {LEVELS[l].label}
                  <span className="text-faint">{l === "watch" ? "≤60m" : l === "warning" ? "≤30m" : "now"}</span>
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-1.5 rounded-full bg-bolt" /> Strike (model)
              </span>
              {layers.ground && (
                <>
                  <span className="inline-flex items-center gap-1.5" title="Reported by a person, not a sensor">
                    <span className="inline-block size-2.5 rounded-full border border-white bg-[#338ced]" /> Person report
                  </span>
                  <span className="inline-flex items-center gap-1.5" title="Several people near a tracked storm">
                    <span className="inline-block size-2.5 rounded-full border-2 border-good" /> Confirmed
                  </span>
                </>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2 rotate-45 bg-faint" /> Beacon
              </span>
            </div>
          </div>
          {!connected && (
            <div className="absolute inset-0 z-[600] grid place-items-center bg-bg/70 backdrop-blur-sm">
              <div className="max-w-sm rounded-2xl border border-line bg-panel p-5 text-center">
                <div className="font-display text-lg font-semibold">Engine offline</div>
                <p className="mt-1 text-sm text-muted">
                  Start it with <code className="rounded bg-panel-3 px-1 font-mono text-xs">cd engine &amp;&amp; uvicorn minchu.main:app</code>. Reconnecting automatically…
                </p>
              </div>
            </div>
          )}
          {connected && mode === "live" && (
            <div className="pointer-events-none absolute inset-x-0 bottom-16 z-[500] flex justify-center px-3">
              <div className="max-w-xl rounded-full border border-line bg-panel/90 px-4 py-2 text-center text-xs text-muted backdrop-blur">
                {liveInfo?.error ? (
                  <>
                    <b className="text-[#ffb08a]">Live weather feed unavailable right now.</b> Retrying automatically. {liveInfo.error.slice(0, 90)}
                  </>
                ) : !liveInfo?.updated_at ? (
                  "Fetching live weather for Raichur, Yadgir and Koppal…"
                ) : cellCount === 0 ? (
                  <>
                    <b className="text-text">No thunderstorm detected</b> over Raichur, Yadgir and Koppal right now. Real weather is checked every few minutes.
                  </>
                ) : null}
              </div>
            </div>
          )}
          {connected && mode === "sim" && !scenarioId && admin && (
            <div className="pointer-events-none absolute inset-x-0 bottom-16 z-[500] flex justify-center">
              <div className="rounded-full border border-bolt/40 bg-panel/90 px-4 py-2 text-xs text-muted backdrop-blur">
                Drill mode. Pick a scenario and press <b className="text-bolt">Start drill</b>, or <b className="text-text">Back to live</b> for real weather.
              </div>
            </div>
          )}
        </div>

        {/* right column */}
        <aside className={cx("flex w-[360px] shrink-0 flex-col border-l border-line bg-bg", selected ? "flex" : "hidden xl:flex")}>
          {selected ? (
            <VillageDrawer
              key={selected}
              id={selected}
              onClose={() => {
                setSelected(null);
                setShelter(null);
              }}
              onDetail={(d: VillageDetail | null) => setShelter(d?.shelter ?? null)}
            />
          ) : (
            <>
              <div className="flex border-b border-line px-2 pt-2">
                {(
                  [
                    ["feed", "Live feed"],
                    ["risk", "Villages at risk"],
                    ["checkon", "Check-on list"],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} onClick={() => setTab(k)} className={cx("-mb-px border-b-2 px-3 py-2 text-xs font-semibold", tab === k ? "border-bolt text-text" : "border-transparent text-faint hover:text-muted")}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1">
                {tab === "feed" && <EventFeed onSelect={setSelected} />}
                {tab === "risk" && <AtRiskList onSelect={setSelected} />}
                {tab === "checkon" && <CheckonList onSelect={setSelected} />}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
