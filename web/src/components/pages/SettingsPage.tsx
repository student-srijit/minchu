"use client";

import { useState } from "react";
import { Bot, CheckCircle2, Circle, Database, KeyRound, Radio, Send, TriangleAlert } from "lucide-react";
import { setAdminToken } from "@/lib/api";
import { useConfig } from "@/components/dashboard/Controls";
import { Button, Panel, Pill } from "@/components/ui";
import LiveCheck from "./LiveCheck";

const KIND_META = {
  data: { label: "Data", icon: Database },
  ai: { label: "AI & voice (free)", icon: Bot },
  channel: { label: "Delivery channels", icon: Radio },
} as const;

export default function SettingsPage() {
  const config = useConfig();
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState(false);
  if (!config) return <div className="h-64 animate-pulse rounded-2xl bg-panel" />;
  const groups = (["data", "ai", "channel"] as const).map((k) => ({ kind: k, items: Object.entries(config.integrations).filter(([, v]) => v.kind === k) }));
  const db = config.integrations.database;
  // the engine says whether the database survives restarts; if it does not say, an SQLite label means it does not
  const dbPersistent = db ? (db.persistent ?? !/sqlite|ephemeral|in-memory/i.test(`${db.label} ${db.detail ?? ""}`)) : null;
  return (
    <div className="space-y-6">
      <LiveCheck />
      {db && (
        <div className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${dbPersistent ? "border-good/40 bg-good/5" : "border-[#ffd06b]/50 bg-[#ffd06b]/5"}`}>
          {dbPersistent ? <Database className="mt-0.5 size-4 shrink-0 text-good" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#ffd06b]" />}
          <div>
            <div className="font-semibold">{dbPersistent ? "Database: persistent (free Postgres)" : "Database: temporary"}</div>
            <p className="mt-0.5 text-muted">
              {dbPersistent
                ? "Registrations, alerts and sign-in codes survive restarts and redeploys."
                : "This engine stores data in a temporary file. When it restarts or redeploys, every registration and sign-in code is lost. Set DATABASE_URL to a free Postgres (Neon or Supabase) to keep them."}
              {db.detail ? <span className="text-faint"> {db.detail}</span> : null}
            </p>
          </div>
        </div>
      )}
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
                      <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                        {v.label}
                        {v.free !== false && <Pill tone="good">free</Pill>}
                        {v.free === false && <Pill tone="warn">trial, optional</Pill>}
                      </div>
                      {key === "telegram" && v.enabled && config.telegram_bot && (
                        <a href={`https://t.me/${config.telegram_bot}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-semibold text-bolt hover:underline">
                          <Send className="size-3" /> t.me/{config.telegram_bot}
                        </a>
                      )}
                      {key === "twilio" && v.enabled && <div className="text-[11px] text-faint">Demo call to {v.demo_numbers} approved number(s) only; nobody else is ever called</div>}
                      {key === "groq" && v.enabled && <div className="text-[11px] text-faint">AI briefs, safety questions and Kannada speech-to-text</div>}
                      {!v.enabled && v.env && (
                        <div className="text-[11px] text-faint">
                          set <code className="font-mono">{v.env}</code>
                        </div>
                      )}
                      {v.error && !(v.env && v.error.includes(v.env)) && <div className="text-[11px] text-[#ff8a8b]">{v.error}</div>}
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
              ["Warning (everyone registered is alerted)", `≤ ${config.thresholds.warning_min} min`],
              ["Danger (strike within)", `${config.thresholds.danger_strike_km} km`],
              ["All clear after", `${config.thresholds.all_clear_min} min quiet (30-30 rule)`],
              ["Alert attempts before volunteer check-on", `${config.thresholds.max_attempts} × every ${config.thresholds.retry_after_min} min`],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="tnum font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-faint">
            Farmers are only alerted at <b>warning</b> (storm ≤ 30 min away). The <b>watch</b> stage goes to volunteers and beacons, so villagers are not trained to ignore false alarms.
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
