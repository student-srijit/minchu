"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, KeyRound, Loader2, Search, UserPlus } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { CHANNEL_LABEL, cx, LANG_LABEL } from "@/lib/format";
import type { Person } from "@/lib/types";
import { useConfig, useIsAdmin } from "@/lib/config";
import { Button, Empty, Panel, Pill } from "@/components/ui";
import VillagePicker from "@/components/VillagePicker";
import Locked from "@/components/Locked";
import CodeReveal from "@/components/CodeReveal";

const ROLES = ["farmer", "labourer", "shepherd", "volunteer", "officer"];
// Alerts are free: Telegram and the Minchu app. There is no paid phone, SMS or WhatsApp delivery.
const REGISTER_CHANNELS: [string, string][] = [
  ["telegram", "Telegram"],
  ["app", "Minchu app"],
];

type Issued = { name: string; token: string };

export default function PeoplePage() {
  const config = useConfig();
  const admin = useIsAdmin();
  const [items, setItems] = useState<Person[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [total, setTotal] = useState(0);
  const [realOnly, setRealOnly] = useState(true);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ name: "", name_kn: "", phone: "", village_id: null as number | null, language: "kn", role: "farmer", channels: ["telegram", "app"], keypad_phone: false, notes: "" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rejected, setRejected] = useState(false); // the operator token was sent and refused
  const [issued, setIssued] = useState<Issued | null>(null);

  const load = useCallback(() => {
    if (!admin) return;
    const params = new URLSearchParams({ limit: "100" });
    if (realOnly) params.set("real", "true");
    if (q) params.set("q", q);
    api.get<{ total: number; items: Person[] }>(`/api/people?${params}`).then((r) => {
      setItems(r.items);
      setTotal(r.total);
      setLoaded(true);
      setRejected(false);
    }).catch((e) => {
      if (e instanceof ApiError && e.status === 401) setRejected(true);
    });
  }, [realOnly, q, admin]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.village_id) return setMsg({ ok: false, text: "Pick a village" });
    setSaving(true);
    setMsg(null);
    try {
      const p = await api.post<Person & { token?: string }>("/api/people", form);
      setMsg({ ok: true, text: `Registered ${p.name}. They will get alerts for their village.` });
      setIssued(p.token ? { name: p.name, token: p.token } : null);
      setForm((f) => ({ ...f, name: "", name_kn: "", phone: "", notes: "" }));
      load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Failed" });
    } finally {
      setSaving(false);
    }
  }

  async function newCode(p: Person) {
    if (!window.confirm(`Issue a new sign-in code for ${p.name}? Their current code (and any phone signed in with it) stops working.`)) return;
    try {
      const r = await api.post<{ token: string }>(`/api/people/${p.id}/token`);
      setIssued({ name: p.name, token: r.token });
      setMsg(null);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Failed" });
    }
  }

  const toggleChannel = (c: string) => setForm((f) => ({ ...f, channels: f.channels.includes(c) ? f.channels.filter((x) => x !== c) : [...f.channels, c] }));

  if (!config && !admin) return <div className="h-64 animate-pulse rounded-2xl bg-panel" />;
  if (!admin || rejected) {
    return (
      <Locked title="Registered people are private" rejected={rejected}>
        Names, villages and numbers of the people who registered are only shown to the operator. To get alerts yourself, register on the Join page.
      </Locked>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
      <Panel kicker="Volunteer form" title={<span className="inline-flex items-center gap-1.5"><UserPlus className="size-4 text-bolt" /> Register a villager</span>}>
        <form onSubmit={save} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-xs text-muted">Name</span>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-10 w-full rounded-lg border border-line-2 bg-panel-2 px-2.5 outline-none focus:border-bolt" placeholder="Full name" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">ಹೆಸರು (Kannada)</span>
              <input value={form.name_kn} onChange={(e) => setForm({ ...form, name_kn: e.target.value })} className="h-10 w-full rounded-lg border border-line-2 bg-panel-2 px-2.5 font-kn outline-none focus:border-bolt" placeholder="ಬಸಮ್ಮ" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-muted">Mobile number (optional, for the volunteer&apos;s records; nothing is sent to it)</span>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" className="h-10 w-full rounded-lg border border-line-2 bg-panel-2 px-2.5 font-mono outline-none focus:border-bolt" placeholder="+91 98xxx xxxxx" />
          </label>
          <div className="space-y-1">
            <span className="text-xs text-muted">Village</span>
            <VillagePicker value={form.village_id} onChange={(id) => setForm({ ...form, village_id: id })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-xs text-muted">Language</span>
              <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} className="h-10 w-full rounded-lg border border-line-2 bg-panel-2 px-2">
                {Object.entries(LANG_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted">Role</span>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="h-10 w-full rounded-lg border border-line-2 bg-panel-2 px-2 capitalize">
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted">Alert them by (free)</span>
            <div className="flex flex-wrap gap-1.5">
              {REGISTER_CHANNELS.map(([k, label]) => (
                <button type="button" key={k} onClick={() => toggleChannel(k)} className={cx("inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs", form.channels.includes(k) ? "border-bolt bg-bolt/10 text-bolt" : "border-line-2 text-muted")}>
                  {form.channels.includes(k) && <Check className="size-3" />} {label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={form.keypad_phone} onChange={(e) => setForm({ ...form, keypad_phone: e.target.checked })} className="accent-[#ffd23f]" /> No smartphone: covered by the village siren and a volunteer check-on
          </label>
          <Button type="submit" variant="primary" className="w-full" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />} Register
          </Button>
          {msg && <p className={cx("text-xs", msg.ok ? "text-[#5fdc72]" : "text-[#ff8a8b]")}>{msg.text}</p>}
        </form>
        {issued && (
          <div className="mt-3">
            <CodeReveal name={issued.name} token={issued.token} onDone={() => setIssued(null)} />
          </div>
        )}
      </Panel>

      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-line-2 bg-panel-2 px-2.5 focus-within:border-bolt">
            <Search className="size-4 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" className="w-full bg-transparent text-sm outline-none placeholder:text-faint" />
          </div>
          {config?.demo_data && (
            <div className="flex rounded-lg border border-line-2 p-0.5 text-xs">
              <button onClick={() => setRealOnly(true)} className={cx("rounded-md px-2.5 py-1", realOnly ? "bg-panel-3 text-text" : "text-faint")}>
                Real registrations
              </button>
              <button onClick={() => setRealOnly(false)} className={cx("rounded-md px-2.5 py-1", !realOnly ? "bg-panel-3 text-text" : "text-faint")}>
                Include simulated
              </button>
            </div>
          )}
          <span className="tnum text-xs text-faint">{total.toLocaleString("en-IN")} people</span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-panel-2 text-left text-[11px] uppercase tracking-wider text-faint">
              <tr>
                <th className="px-3 py-2 font-semibold">Person</th>
                <th className="px-3 py-2 font-semibold">Village</th>
                <th className="px-3 py-2 font-semibold">Phone</th>
                <th className="px-3 py-2 font-semibold">Channels</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((p) => (
                <tr key={p.id} className="hover:bg-panel-2">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5 font-medium">
                      {p.name} {p.is_demo && <Pill tone="bolt">demo</Pill>} {p.is_synthetic && <Pill>simulated</Pill>}
                    </div>
                    <div className="text-xs text-faint">
                      <span className="font-kn">{p.name_kn}</span> {p.role} · {LANG_LABEL[p.language] ?? p.language}
                    </div>
                    <button onClick={() => newCode(p)} title="Replace this person's sign-in code" className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-bolt hover:underline">
                      <KeyRound className="size-3" /> New sign-in code
                    </button>
                  </td>
                  <td className="px-3 py-2 text-muted">
                    {p.village} <span className="text-faint">· {p.taluk}</span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted">{p.phone || "–"}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {p.channels.map((c) => (
                        <Pill key={c} tone="info">
                          {CHANNEL_LABEL[c] ?? c}
                        </Pill>
                      ))}
                      {p.keypad_phone && <Pill>no smartphone</Pill>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {loaded && items.length === 0 && (
            <Empty title={q ? "No one matches that name" : "No one has registered yet"}>
              {q ? "Try a different spelling." : "People appear here as they register through the Telegram bot, the Android app, or the form on this page."}
            </Empty>
          )}
        </div>
      </div>
    </div>
  );
}
