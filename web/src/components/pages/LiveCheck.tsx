"use client";

import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, CircleDashed, Loader2, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { Button, Panel, Pill } from "@/components/ui";

interface CheckResult {
  key: string;
  label: string;
  ok: boolean | null;
  ms: number;
  detail: string;
  kind: string;
  needs_key: boolean;
  status?: "ok" | "degraded" | "failed" | "off" | "build";
}

const STATE = {
  ok: { icon: CheckCircle2, cls: "text-good", label: "Working" },
  degraded: { icon: AlertTriangle, cls: "text-warn", label: "Degraded: backup working" },
  build: { icon: CircleDashed, cls: "text-faint", label: "Build-time only" },
  bad: { icon: XCircle, cls: "text-danger", label: "Failed" },
  off: { icon: CircleDashed, cls: "text-faint", label: "Not configured" },
};

/** Runs a real round trip against every external service (GET /api/integrations/check). */
export default function LiveCheck() {
  const [res, setRes] = useState<{ checked_at: string; results: CheckResult[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run() {
    setBusy(true);
    setErr("");
    try {
      setRes(await api.get("/api/integrations/check"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "check failed");
    } finally {
      setBusy(false);
    }
  }

  const stateOf = (r: CheckResult) => r.status ?? (r.ok === true ? "ok" : r.ok === false ? "failed" : "off");
  const counted = res?.results.filter((r) => !r.needs_key && stateOf(r) !== "build") ?? [];
  const up = counted.filter((r) => ["ok", "degraded"].includes(stateOf(r))).length;
  const degraded = counted.filter((r) => stateOf(r) === "degraded").length;

  return (
    <Panel
      kicker="Before you present"
      title={
        <span className="inline-flex items-center gap-1.5">
          <Activity className="size-4 text-bolt" /> Live service check
        </span>
      }
      action={
        <Button size="sm" variant="primary" onClick={run} disabled={busy}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Activity className="size-3.5" />} {busy ? "Checking…" : res ? "Run again" : "Run live check"}
        </Button>
      }
      bodyClass="p-0"
    >
      {!res && !busy && !err && <p className="px-4 py-4 text-sm text-muted">Makes a real request to every service: weather (Open-Meteo, MET Norway), map tiles, Kannada voice, push, the MQTT broker, Telegram, Groq and the database. Everything is free; the optional Twilio demo-call trial is checked only if you set it up. Takes about 10 seconds.</p>}
      {err && <p className="px-4 py-4 text-sm text-[#ff8a8b]">{err}</p>}
      {busy && !res && <p className="px-4 py-4 text-sm text-muted">Contacting services…</p>}
      {res && (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-xs">
            <Pill tone={up === counted.length && degraded === 0 ? "good" : "warn"}>
              {up}/{counted.length} free services working{degraded ? ` (${degraded} on a backup)` : ""}
            </Pill>
            <span className="text-faint">checked {new Date(res.checked_at).toLocaleTimeString("en-IN", { hour12: false })}</span>
          </div>
          <ul className="divide-y divide-line">
            {res.results.map((r) => {
              const st = stateOf(r);
              const s = st === "ok" ? STATE.ok : st === "degraded" ? STATE.degraded : st === "build" ? STATE.build : st === "failed" ? STATE.bad : STATE.off;
              return (
                <li key={r.key} className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5">
                  <s.icon className={`mt-0.5 size-4 ${s.cls}`} aria-label={s.label} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {r.label} <span className="text-[11px] font-normal text-faint">{s.label} · {r.kind}</span>
                    </div>
                    <div className="text-xs text-muted">{r.detail}</div>
                  </div>
                  <span className="tnum font-mono text-[11px] text-faint">{r.ms ? `${r.ms} ms` : "–"}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
}
