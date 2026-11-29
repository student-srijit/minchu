"use client";

import { useEffect, useState } from "react";
import { FastForward, Pause, Play, RotateCcw, Square, Satellite, FlaskConical } from "lucide-react";
import { api } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { clock, cx } from "@/lib/format";
import type { EngineConfig } from "@/lib/types";
import { Button } from "@/components/ui";

const SPEEDS = [1, 6, 12, 24, 48];

export function useConfig() {
  const [config, setConfig] = useState<EngineConfig | null>(null);
  const connected = useEngine((s) => s.connected);
  useEffect(() => {
    if (!connected) return;
    api.get<EngineConfig>("/api/config").then(setConfig).catch(() => {});
  }, [connected]);
  return config;
}

export function SimClock() {
  const t = useEngine((s) => s.snapshot?.t);
  const mode = useEngine((s) => s.snapshot?.mode);
  const speed = useEngine((s) => s.snapshot?.speed);
  return (
    <div className="flex items-center gap-2">
      <span className={cx("rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wider", mode === "live" ? "bg-good/20 text-[#5fdc72]" : "bg-bolt/15 text-bolt")}>{mode === "live" ? "LIVE" : "SIMULATION"}</span>
      <span className="tnum font-mono text-sm text-text">{clock(t)}</span>
      {mode === "sim" && speed !== undefined && <span className="tnum font-mono text-[11px] text-faint">×{speed}</span>}
    </div>
  );
}

export default function Controls({ config }: { config: EngineConfig | null }) {
  const scenario = useEngine((s) => s.snapshot?.scenario);
  const mode = useEngine((s) => s.snapshot?.mode);
  const speed = useEngine((s) => s.snapshot?.speed ?? 12);
  const [pick, setPick] = useState("raichur_squall");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {mode !== "live" && (
        <>
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="h-9 max-w-[260px] rounded-lg border border-line-2 bg-panel-2 px-2.5 text-sm text-text outline-none focus:border-bolt"
            aria-label="Storm scenario"
          >
            {(config?.scenarios ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {scenario ? (
            <Button variant="ghost" onClick={() => run(() => api.post("/api/sim/stop"))} disabled={busy}>
              <Square className="size-3.5" /> Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={() => run(() => api.post("/api/sim/start", { scenario: pick }))} disabled={busy || !config}>
              <Play className="size-3.5" fill="currentColor" /> Start storm
            </Button>
          )}
          <div className="flex h-9 items-center rounded-lg border border-line-2 bg-panel-2 p-0.5" role="group" aria-label="Simulation speed">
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
          <Button variant="ghost" size="md" onClick={() => run(() => api.post("/api/sim/reset"))} disabled={busy} title="Clear storm state">
            <RotateCcw className="size-3.5" />
          </Button>
        </>
      )}
      <Button
        variant="solid"
        onClick={() => run(() => api.post("/api/mode", { mode: mode === "live" ? "sim" : "live" }))}
        disabled={busy}
        title={mode === "live" ? "Back to simulation" : "Detect real thunderstorms from Open-Meteo"}
      >
        {mode === "live" ? <FlaskConical className="size-3.5" /> : <Satellite className="size-3.5" />}
        {mode === "live" ? "Simulation" : "Go live"}
      </Button>
      {err && <span className="text-xs text-[#ff8a8b]">{err}</span>}
    </div>
  );
}
