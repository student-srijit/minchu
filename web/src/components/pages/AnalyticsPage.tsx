"use client";

import { useEffect, useState } from "react";
import { Building2, Languages, MapPinned, RadioTower, Smartphone, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { CHANNEL_LABEL, compact, full, hm, LANG_LABEL, pct } from "@/lib/format";
import type { LiveStats, TimelinePoint } from "@/lib/types";
import { Panel, SegmentedBar, StatTile } from "@/components/ui";
import { BarList, LineChart } from "@/components/charts";

interface Stats {
  coverage: { villages: number; villages_with_shelter: number; population: number; registered: number; registered_real: number; by_role: Record<string, number>; by_language: Record<string, number>; keypad_phones: number; beacons: number };
  history: { storms: number; alerts: number; messages_by_channel: Record<string, number>; alert_delivery_status: Record<string, number> };
  live: LiveStats;
  timeline: TimelinePoint[];
  taluks: { taluk: string; district: string; villages: number; population: number; warning: number; danger: number; alerted?: number; safe?: number; help?: number }[];
}

export default function AnalyticsPage() {
  const [s, setS] = useState<Stats | null>(null);
  const tick = useEngine((st) => (st.snapshot ? Math.floor(new Date(st.snapshot.t).getTime() / 30000) : 0));
  const liveTimeline = useEngine((st) => st.timeline);
  useEffect(() => {
    api.get<Stats>("/api/stats").then(setS).catch(() => {});
  }, [tick]);
  if (!s) return <div className="h-64 animate-pulse rounded-2xl bg-panel" />;
  const tl = (liveTimeline.length >= (s.timeline?.length ?? 0) ? liveTimeline : s.timeline) ?? [];
  const c = s.coverage;
  const channelRows = Object.entries(s.history.messages_by_channel)
    .map(([k, v]) => ({ label: CHANNEL_LABEL[k] ?? k, value: v }))
    .sort((a, b) => b.value - a.value);
  const langRows = Object.entries(c.by_language)
    .map(([k, v]) => ({ label: LANG_LABEL[k] ?? k, value: v }))
    .sort((a, b) => b.value - a.value);
  const ds = s.history.alert_delivery_status;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Villages covered" value={full(c.villages)} icon={<MapPinned className="size-3" />} sub="Raichur · Yadgir · Koppal" />
        <StatTile label="Mapped shelters" value={pct(c.villages_with_shelter, c.villages)} icon={<Building2 className="size-3" />} sub={`${full(c.villages_with_shelter)} villages`} />
        <StatTile label="Population" value={compact(c.population)} icon={<Users className="size-3" />} sub="in covered villages" />
        <StatTile label="Registered" value={compact(c.registered)} icon={<Users className="size-3" />} sub={c.registered > c.registered_real ? `${full(c.registered_real)} real, rest simulated` : "real registrations"} />
        <StatTile label="No smartphone" value={pct(c.keypad_phones, c.registered)} icon={<Smartphone className="size-3" />} sub="siren + volunteer check-on" />
        <StatTile label="Beacons" value={c.beacons} icon={<RadioTower className="size-3" />} sub="village sirens" />
      </div>

      <Panel kicker="Current / last storm" title="Alerted vs confirmed safe over time">
        {tl.length > 1 ? (
          <LineChart
            labels={tl.map((p) => hm(p.t))}
            series={[
              { key: "alerted", label: "People alerted", color: "var(--series-1)", values: tl.map((p) => p.alerted) },
              { key: "safe", label: "Confirmed safe", color: "var(--series-3)", values: tl.map((p) => p.safe) },
              { key: "help", label: "Asked for help", color: "var(--series-2)", values: tl.map((p) => p.help) },
            ]}
          />
        ) : (
          <p className="py-10 text-center text-sm text-faint">No storm to chart yet. This fills in when people are first alerted, whether in a real storm or a drill.</p>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel kicker="All storms" title="Alert outcome (deliveries)">
          <SegmentedBar
            height={14}
            parts={[
              { label: "Safe", value: ds.confirmed ?? 0, color: "var(--series-3)" },
              { label: "Help", value: ds.help ?? 0, color: "var(--series-2)" },
              { label: "No answer / other", value: Object.entries(ds).filter(([k]) => k !== "confirmed" && k !== "help").reduce((a, [, v]) => a + v, 0), color: "var(--series-1)" },
            ]}
          />
          <div className="mt-4 grid grid-cols-2 gap-2 text-center text-xs">
            <div className="rounded-lg bg-panel-2 p-2">
              <div className="tnum font-display text-xl font-semibold">{s.history.storms}</div>
              <div className="text-faint">storms handled</div>
            </div>
            <div className="rounded-lg bg-panel-2 p-2">
              <div className="tnum font-display text-xl font-semibold">{compact(s.history.alerts)}</div>
              <div className="text-faint">village alerts</div>
            </div>
          </div>
        </Panel>
        <Panel kicker="Channels" title="Messages sent by channel">
          {channelRows.length ? <BarList rows={channelRows} /> : <p className="text-sm text-faint">No messages yet.</p>}
        </Panel>
        <Panel kicker="Inclusion" title={<span className="inline-flex items-center gap-1.5"><Languages className="size-4" /> Registered people by language</span>}>
          {langRows.length ? <BarList rows={langRows} /> : <p className="text-sm text-faint">No one has registered yet.</p>}
        </Panel>
      </div>

      <Panel kicker="By taluk" title="Where the storm hit and who answered" bodyClass="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-panel-2 text-left text-[11px] uppercase tracking-wider text-faint">
              <tr>
                <th className="px-4 py-2 font-semibold">Taluk</th>
                <th className="px-4 py-2 text-right font-semibold">Villages</th>
                <th className="px-4 py-2 text-right font-semibold">Population</th>
                <th className="px-4 py-2 text-right font-semibold">Warning / danger now</th>
                <th className="px-4 py-2 font-semibold">Alerted → safe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {s.taluks.map((t) => (
                <tr key={t.taluk} className="hover:bg-panel-2">
                  <td className="px-4 py-2 font-medium">
                    {t.taluk} <span className="text-xs text-faint">· {t.district}</span>
                  </td>
                  <td className="tnum px-4 py-2 text-right text-muted">{t.villages}</td>
                  <td className="tnum px-4 py-2 text-right text-muted">{compact(t.population)}</td>
                  <td className="tnum px-4 py-2 text-right text-muted">
                    {t.warning} / {t.danger}
                  </td>
                  <td className="px-4 py-2">
                    {t.alerted ? (
                      <div className="flex items-center gap-2">
                        <div className="flex h-2 w-32 gap-[2px] overflow-hidden rounded-full bg-panel-3">
                          <div style={{ width: `${(100 * (t.safe ?? 0)) / t.alerted}%`, background: "var(--series-3)" }} />
                          <div style={{ width: `${(100 * (t.help ?? 0)) / t.alerted}%`, background: "var(--series-2)" }} />
                        </div>
                        <span className="tnum text-xs text-muted">
                          {full(t.safe ?? 0)}/{full(t.alerted)} safe
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-faint">–</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
