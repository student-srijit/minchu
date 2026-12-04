"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { AlertTriangle, CheckCircle2, CloudLightning, Loader2, LifeBuoy, PhoneCall, RefreshCw, Sparkles, Users, Zap, Clock, Thermometer } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useIsAdmin } from "@/lib/config";
import { useEngine } from "@/lib/store";
import { compact, cx, etaText, full, hm, LEVEL_BY_CODE, pct, wmo, compass } from "@/lib/format";
import type { CheckonItem, EventT } from "@/lib/types";
import Locked from "@/components/Locked";
import { Button, Empty, LevelBadge, Panel, Pill, SegmentedBar, StatTile } from "@/components/ui";

export function KpiPanel() {
  const stats = useEngine((s) => s.snapshot?.stats);
  if (!stats) return <div className="grid grid-cols-2 gap-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[74px] animate-pulse rounded-xl bg-panel-2" />)}</div>;
  const p = stats.people;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Villages in danger" value={stats.villages.danger} accent="var(--danger)" icon={<span aria-hidden>●</span>} sub={`${stats.villages.warning} warning · ${stats.villages.watch} watch`} />
        <StatTile label="People at risk" value={compact(stats.population_at_risk)} accent="var(--warn)" icon={<Users className="size-3" />} sub="in warned villages" />
        <StatTile label="Alerted" value={compact(p.alerted)} icon={<PhoneCall className="size-3" />} sub={`${compact(p.reached)} reached`} />
        <StatTile label="Confirmed safe" value={pct(p.safe, p.alerted)} accent="var(--good)" icon={<CheckCircle2 className="size-3" />} sub={`${full(p.safe)} confirmed`} />
        <StatTile label="Help requests" value={p.help} accent="var(--danger)" icon={<LifeBuoy className="size-3" />} sub={`${p.escalated} unreachable → volunteers`} />
        <StatTile label="Median time to safe" value={stats.median_confirm_min !== null ? `${stats.median_confirm_min}m` : "–"} icon={<Clock className="size-3" />} sub={`${stats.strikes.last_10min} strikes / 10 min`} />
      </div>
      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
          <span className="font-medium">Response from alerted people</span>
          <span className="tnum">{full(p.alerted)} total</span>
        </div>
        <SegmentedBar
          parts={[
            { label: "Safe", value: p.safe, color: "var(--series-3)" },
            { label: "Help", value: p.help, color: "var(--series-2)" },
            { label: "Pending", value: p.pending, color: "var(--series-1)" },
          ]}
        />
      </div>
    </div>
  );
}

export function BriefCard() {
  const [brief, setBrief] = useState<{ brief: string; ai: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const cells = useEngine((s) => s.snapshot?.cells.length ?? 0);
  const alerted = useEngine((s) => s.snapshot?.stats.people.alerted ?? 0);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBrief(await api.post<{ brief: string; ai: boolean }>("/api/brief"));
    } catch {
      setBrief({ brief: "Could not reach the engine.", ai: false });
    } finally {
      setLoading(false);
    }
  }, []);
  return (
    <Panel
      kicker="Situation brief"
      title={
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-bolt" /> {brief?.ai ? "Written by AI (Groq, free)" : "Duty analyst"}
        </span>
      }
      action={
        <Button size="sm" variant="ghost" onClick={load} disabled={loading || (!cells && !alerted)}>
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} {brief ? "Refresh" : "Generate"}
        </Button>
      }
    >
      {brief ? (
        <div className="prose-report text-[13px] [&_p]:my-1.5 [&_ol]:my-1">
          <ReactMarkdown>{brief.brief}</ReactMarkdown>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-faint">{cells || alerted ? "Generate a brief for the taluk officer: where the storms are, who has not confirmed safe, what to do next." : "A brief can be written once a thunderstorm is being tracked or people have been alerted."}</p>
      )}
    </Panel>
  );
}

const SEV_TONE: Record<string, string> = {
  critical: "border-l-danger",
  high: "border-l-warn",
  medium: "border-l-watch",
  low: "border-l-watch/60",
  ok: "border-l-good",
  info: "border-l-line-2",
};

export function EventFeed({ onSelect }: { onSelect: (id: number) => void }) {
  const events = useEngine((s) => s.events);
  const [filter, setFilter] = useState<"all" | "critical">("all");
  const shown = useMemo(() => (filter === "all" ? events : events.filter((e) => e.severity === "critical" || e.severity === "high")), [events, filter]);
  const mode = useEngine((s) => s.snapshot?.mode);
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 px-3 pt-2">
        {(["all", "critical"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cx("rounded-md px-2 py-1 text-[11px] font-medium", filter === f ? "bg-panel-3 text-text" : "text-faint hover:text-muted")}>
            {f === "all" ? "Everything" : "Urgent only"}
          </button>
        ))}
      </div>
      <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {shown.length === 0 && <Empty icon={<CloudLightning className="size-6" />} title={mode === "sim" ? "Drill is idle" : "Quiet skies"}>{mode === "sim" ? "Events appear here once a drill is started." : "No thunderstorm detected right now. Events appear here when one is, and as people respond."}</Empty>}
        {shown.map((e: EventT, i) => (
          <li
            key={`${e.ts}-${i}`}
            onClick={() => e.village_id && onSelect(e.village_id)}
            className={cx("animate-slide-in rounded-md border-l-2 bg-panel-2/70 px-2.5 py-1.5 text-[12px] leading-snug", SEV_TONE[e.severity] ?? "border-l-line-2", !!e.village_id && "cursor-pointer hover:bg-panel-3")}
          >
            <span className="tnum mr-1.5 font-mono text-[10px] text-faint">{hm(e.ts)}</span>
            <span className="text-[#d3dce7]">{e.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function AtRiskList({ onSelect }: { onSelect: (id: number) => void }) {
  const levels = useEngine((s) => s.snapshot?.levels);
  const villages = useEngine((s) => s.villages);
  const rows = useMemo(
    () =>
      (levels ?? [])
        .filter((r) => r[1] >= 1)
        .sort((a, b) => b[1] - a[1] || (a[2] ?? 0) - (b[2] ?? 0))
        .slice(0, 120),
    [levels],
  );
  if (!rows.length) return <Empty icon={<CheckCircle2 className="size-6" />} title="No village under threat">Villages appear here when a real thunderstorm is forecast to reach them.</Empty>;
  return (
    <ul className="h-full divide-y divide-line overflow-y-auto">
      {rows.map(([id, code, eta]) => {
        const v = villages.get(id);
        if (!v) return null;
        return (
          <li key={id}>
            <button onClick={() => onSelect(id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-panel-2">
              <LevelBadge level={LEVEL_BY_CODE[code]} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">
                  {v.name} {v.name_kn && <span className="font-kn text-xs text-faint">· {v.name_kn}</span>}
                </div>
                <div className="truncate text-[11px] text-faint">
                  {v.taluk} · pop {compact(v.population)}
                </div>
              </div>
              <div className="tnum text-right font-mono text-xs text-muted">{code === 3 ? "now" : etaText(eta)}</div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function CheckonList({ onSelect }: { onSelect: (id: number) => void }) {
  const [data, setData] = useState<{ counts: { help: number; escalated: number; pending: number }; items: CheckonItem[] } | null>(null);
  const tick = useEngine((s) => (s.snapshot ? Math.floor(new Date(s.snapshot.t).getTime() / 20000) : 0));
  const connected = useEngine((s) => s.connected);
  const admin = useIsAdmin();
  const [rejected, setRejected] = useState(false); // the saved operator token was refused
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!connected || !admin) return;
    api
      .get<typeof data>("/api/checkon?limit=150")
      .then((d) => (setData(d), setRejected(false)))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setRejected(true);
      });
  }, [tick, connected, admin]);
  async function mark(it: CheckonItem, outcome: "safe" | "help") {
    setErr("");
    try {
      await api.post("/api/checkon/mark", { alert_id: it.alert_id, person_id: it.person.id, outcome, by: "officer (dashboard)" });
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 401 ? "The operator token was not accepted, so this was not saved. Check it in Settings." : e instanceof Error ? e.message : "Could not save that");
      return;
    }
    setData((d) => (d ? { ...d, items: d.items.filter((x) => !(x.person.id === it.person.id && x.alert_id === it.alert_id) || outcome === "help") } : d));
  }
  if (!admin || rejected) {
    return (
      <Locked title="The check-on list is private" rejected={rejected}>
        It names the people who have not confirmed safe, so only the operator and village volunteers see it.
      </Locked>
    );
  }
  if (!data) return <Empty title="Loading…" />;
  if (!data.items.length) return <Empty icon={<CheckCircle2 className="size-6" />} title="Nobody to check on">People who were alerted and have not confirmed safe appear here, with anyone who asked for help at the top.</Empty>;
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-2 px-3 py-2 text-[11px]">
        <Pill tone="bad">{data.counts.help} need help</Pill>
        <Pill tone="warn">{data.counts.escalated} unreachable</Pill>
        <Pill>{data.counts.pending} not yet safe</Pill>
      </div>
      {err && (
        <p role="alert" className="px-3 pb-1 text-xs text-[#ff8a8b]">
          {err}
        </p>
      )}
      <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {data.items.map((it) => (
          <li key={`${it.alert_id}-${it.person.id}`} className="flex items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1 cursor-pointer" onClick={() => onSelect(it.village_id)}>
              <div className="flex items-center gap-1.5 truncate text-[13px] font-medium">
                {it.status === "help" && <AlertTriangle className="size-3.5 shrink-0 text-danger" />}
                {it.person.name}
                {it.person.name_kn && <span className="font-kn text-xs font-normal text-faint">{it.person.name_kn}</span>}
              </div>
              <div className="truncate text-[11px] text-faint">
                {it.village} · {it.person.role} · {it.status === "help" ? "pressed 2 (help)" : it.escalated ? `no answer ×${it.attempts}` : it.status.replace("_", " ")}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => mark(it, "safe")} title="Volunteer confirmed this person is safe">
              Safe
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WeatherStrip() {
  const weather = useEngine((s) => s.weather);
  if (!weather.length) return null;
  return (
    <div className="flex gap-2 overflow-x-auto">
      {weather.map((w) => (
        <div key={w.name} className="shrink-0 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 backdrop-blur" title={`CAPE ${w.cape ?? "–"} J/kg · wind ${w.wind_kmh ?? "–"} km/h from ${w.wind_dir !== null ? compass(w.wind_dir) : "–"}`}>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-text">
            {w.weather_code !== null && w.weather_code >= 95 ? <Zap className="size-3 text-bolt" /> : <Thermometer className="size-3 text-faint" />}
            {w.name}
          </div>
          <div className="tnum text-[10px] text-faint">
            {w.temp_c !== null ? `${Math.round(w.temp_c)}°C` : "–"} · {wmo(w.weather_code)} · CAPE {w.cape ?? "–"}
          </div>
        </div>
      ))}
      <div className="shrink-0 self-center px-1 text-[10px] text-faint">Live weather model data</div>
    </div>
  );
}
