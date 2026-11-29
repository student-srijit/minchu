"use client";

import { useState } from "react";
import { Bot, CheckCircle2, Circle, Database, KeyRound, Radio } from "lucide-react";
import { setAdminToken } from "@/lib/api";
import { useConfig } from "@/components/dashboard/Controls";
import { Button, Panel, Pill } from "@/components/ui";
import LiveCheck from "./LiveCheck";

const KIND_META = {
  data: { label: "Data", icon: Database },
  ai: { label: "AI & voice", icon: Bot },
  channel: { label: "Delivery channels", icon: Radio },
} as const;

export default function SettingsPage() {
  const config = useConfig();
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState(false);
  if (!config) return <div className="h-64 animate-pulse rounded-2xl bg-panel" />;
  const groups = (["data", "ai", "channel"] as const).map((k) => ({ kind: k, items: Object.entries(config.integrations).filter(([, v]) => v.kind === k) }));
  return (
    <div className="space-y-6">
      <LiveCheck />
      <div className="grid gap-6 lg:grid-cols-3">
        {groups.map(({ kind, items }) => {
          const M = KIND_META[kind];
          return (
            <Panel key={kind} kicker={`${items.filter(([, v]) => v.enabled).length}/${items.length} active`} title={<span className="inline-flex items-center gap-1.5"><M.icon className="size-4 text-bolt" /> {M.label}</span>}>
              <ul className="space-y-2.5">
                {items.map(([key, v]) => (
                  <li key={key} className="flex items-start gap-2.5">
                    {v.enabled ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" /> : <Circle className="mt-0.5 size-4 shrink-0 text-faint" />}
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{v.label}</div>
                      {!v.enabled && v.env && (
                        <div className="text-[11px] text-faint">
                          set <code className="font-mono">{v.env}</code>
                        </div>
                      )}
                      {key === "twilio_voice" && v.enabled && !v.webhooks && <div className="text-[11px] text-[#ffd06b]">set PUBLIC_BASE_URL to capture keypresses</div>}
                      {v.error && <div className="text-[11px] text-[#ff8a8b]">{v.error}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          );
        })}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel kicker="How alerts are decided" title="Thresholds">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {[
              ["Strike buffer around storm core", `${config.thresholds.strike_buffer_km} km`],
              ["Watch (volunteers + beacon amber)", `≤ ${config.thresholds.watch_min} min`],
              ["Warning (everyone is called)", `≤ ${config.thresholds.warning_min} min`],
              ["Danger (strike within)", `${config.thresholds.danger_strike_km} km`],
              ["All clear after", `${config.thresholds.all_clear_min} min quiet (30-30 rule)`],
              ["Call attempts before volunteer check-on", `${config.thresholds.max_attempts} × every ${config.thresholds.retry_after_min} min`],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="tnum font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-faint">
            Farmers are only called at <b>warning</b> (storm ≤ 30 min away). The <b>watch</b> stage goes to volunteers and beacons, so villagers are not trained to ignore false alarms.
          </p>
        </Panel>
        <Panel kicker="Security" title={<span className="inline-flex items-center gap-1.5"><KeyRound className="size-4" /> Operator token</span>}>
          <p className="text-sm text-muted">
            {config.admin_protected ? "Storm controls are protected. Enter the operator token to use them from this browser." : "Controls are open (no MINCHU_ADMIN_TOKEN set). Set one before deploying publicly."}
          </p>
          <div className="mt-3 flex gap-2">
            <input value={token} onChange={(e) => setToken(e.target.value)} type="password" placeholder="MINCHU_ADMIN_TOKEN" className="h-9 flex-1 rounded-lg border border-line-2 bg-panel-2 px-2.5 font-mono text-sm outline-none focus:border-bolt" />
            <Button
              variant="solid"
              onClick={() => {
                setAdminToken(token);
                setSaved(true);
              }}
            >
              Save
            </Button>
          </div>
          {saved && <p className="mt-2 text-xs text-[#5fdc72]">Saved for this browser.</p>}
          <div className="mt-4 flex flex-wrap gap-1.5 text-[11px]">
            <Pill>mode: {config.mode}</Pill>
            <Pill>public URL: {config.public_base_url ?? "not set"}</Pill>
            <Pill>Telegram: {config.telegram_bot ? `@${config.telegram_bot}` : "off"}</Pill>
          </div>
        </Panel>
      </div>
    </div>
  );
}
