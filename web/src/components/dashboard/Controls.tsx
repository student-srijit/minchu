"use client";

import { useState } from "react";
import Link from "next/link";
import { FastForward, FlaskConical, Pause, Play, RotateCcw, Satellite, Square } from "lucide-react";
import { api } from "@/lib/api";
import { refreshConfig, useConfig, useIsAdmin } from "@/lib/config";
import { useEngine } from "@/lib/store";
import { clock, cx } from "@/lib/format";
import type { EngineConfig } from "@/lib/types";
import { Button } from "@/components/ui";

export { useConfig };

const SPEEDS = [1, 6, 12, 24, 48];

/** LIVE (real weather, real people) or DRILL (a simulated storm; messages to real people are labelled DRILL). */
export function ModeBadge() {
  const snapMode = useEngine((s) => s.snapshot?.mode);
  const config = useConfig();
  const mode = snapMode ?? config?.mode;
  if (!mode) return <span className="h-5 w-12 animate-pulse rounded-md bg-panel-3" aria-hidden />;
  return mode === "live" ? (
    <span className="rounded-md bg-good/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[#5fdc72]">LIVE</span>
  ) : (
    <span className="rounded-md bg-bolt px-2 py-0.5 text-[11px] font-extrabold tracking-wider text-bolt-ink shadow-[0_0_18px_rgba(255,210,63,0.35)]">DRILL</span>
  );
}

export function SimClock() {
  const t = useEngine((s) => s.snapshot?.t);
  const mode = useEngine((s) => s.snapshot?.mode);
  const speed = useEngine((s) => s.snapshot?.speed);
  return (
    <div className="flex items-center gap-2">
      <ModeBadge />
      <span className="tnum font-mono text-sm text-text">{clock(t)}</span>
      {mode === "sim" && speed !== undefined && <span className="tnum font-mono text-[11px] text-faint">×{speed}</span>}
    </div>
  );
}

/** Banner shown to everyone while a drill is running, so nobody mistakes it for a real storm. */
export function DrillBanner() {
  const mode = useEngine((s) => s.snapshot?.mode);
  if (mode !== "sim") return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-bolt/40 bg-bolt/15 px-4 py-1.5 text-xs text-bolt">
      <b className="tracking-wider">DRILL</b>
      <span className="text-[#f3dc8a]">Drill: simulated storm. Alerts sent to real people are labelled DRILL.</span>
    </div>
  );
}

/**
 * Operators only. Live mode: a button to start a drill. Drill mode: the drill controls (scenario, start/stop,
 * speed, reset) and a way back to live. Everyone else gets a read-only dashboard.
 */
export default function Controls({ config }: { config: EngineConfig | null }) {
  const admin = useIsAdmin();
  const scenario = useEngine((s) => s.snapshot?.scenario);
  const mode = useEngine((s) => s.snapshot?.mode);
  const speed = useEngine((s) => s.snapshot?.speed ?? 12);
  const [pick, setPick] = useState("raichur_squall");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setErr("");
    try {
      await fn();
      after?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  if (!admin) {
    return (
      <Link href="/settings" className="text-xs text-faint hover:text-muted" title="Only operators can run drills">
        Read-only view · operator sign-in
      </Link>
    );
  }

  const setMode = (m: "live" | "sim") => run(() => api.post("/api/mode", { mode: m }), refreshConfig);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {mode === "sim" ? (
        <>
          <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-bolt">Drill</span>
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="h-9 max-w-[260px] rounded-lg border border-line-2 bg-panel-2 px-2.5 text-sm text-text outline-none focus:border-bolt"
            aria-label="Drill scenario"
          >
            {(config?.scenarios ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {scenario ? (
            <Button variant="ghost" onClick={() => run(() => api.post("/api/sim/stop"))} disabled={busy}>
              <Square className="size-3.5" /> Stop drill
            </Button>
          ) : (
            <Button variant="primary" onClick={() => run(() => api.post("/api/sim/start", { scenario: pick }))} disabled={busy || !config}>
              <Play className="size-3.5" fill="currentColor" /> Start drill
            </Button>
          )}
          <div className="flex h-9 items-center rounded-lg border border-line-2 bg-panel-2 p-0.5" role="group" aria-label="Drill speed">
            {speed === 0 ? (
              <button className="grid h-8 w-8 place-items-center rounded-md text-bolt" onClick={() => run(() => api.post("/api/sim/speed", { speed: 12 }))} title="Resume">
                <Play className="size-3.5" />
              </button>
            ) : (
              <button className="grid h-8 w-8 place-items-center rounded-md text-muted hover:text-text" onClick={() => run(() => api.post("/api/sim/speed", { speed: 0 }))} title="Pause">
                <Pause className="size-3.5" />
              </button>
            )}
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => run(() => api.post("/api/sim/speed", { speed: s }))}
                className={cx("tnum h-8 rounded-md px-2 font-mono text-xs", speed === s ? "bg-panel-3 text-bolt" : "text-muted hover:text-text")}
              >
                {s}×
              </button>
            ))}
            <FastForward className="mx-1 size-3.5 text-faint" aria-hidden />
          </div>
          <Button variant="ghost" size="md" onClick={() => run(() => api.post("/api/sim/reset"))} disabled={busy} title="Clear drill state">
            <RotateCcw className="size-3.5" />
          </Button>
          <Button variant="solid" onClick={() => setMode("live")} disabled={busy} title="Stop the drill and go back to real weather">
            <Satellite className="size-3.5" /> Back to live
          </Button>
        </>
      ) : (
        <Button variant="solid" onClick={() => setMode("sim")} disabled={busy || !mode} title="Rehearse with a simulated storm. Messages to real people are labelled DRILL.">
          <FlaskConical className="size-3.5" /> Run a drill
        </Button>
      )}
      {err && <span className="text-xs text-[#ff8a8b]">{err}</span>}
    </div>
  );
}
