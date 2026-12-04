"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, HeartPulse, MapPin, Pencil, Phone, Plus, ShieldAlert, Trash2, Users } from "lucide-react";
import { useHydrated, useLocalString, writeLocal } from "@/lib/localStore";
import { WEB_PERSON_KEY, parseWebPerson, pushApi } from "@/lib/webpush";
import { ENGINE_URL } from "@/lib/api";
import { getFix, watchFix } from "@/lib/geo";
import { PHONE_ACCESS, RELATIONSHIPS, STATUS_UI, call, sourceLine, type Dependant, type HouseholdView } from "@/lib/household";
import ChangeVillage from "@/components/ChangeVillage";
import StatusBadge from "@/components/household/StatusBadge";
import { Button, Panel, Pill } from "@/components/ui";

type Msg = { tone: "good" | "bad" | "info"; text: string } | null;

const BLANK = { name: "", age: "", relationship: "child", phone_access: "none", notes: "" };

function Line({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" aria-live="polite" className={`mt-3 text-sm ${msg.tone === "good" ? "text-good" : msg.tone === "bad" ? "text-danger" : "text-muted"}`}>
      {msg.text}
    </p>
  );
}

export default function HouseholdPage() {
  const ready = useHydrated();
  const raw = useLocalString(WEB_PERSON_KEY);
  const person = useMemo(() => parseWebPerson(raw), [raw]);
  const [view, setView] = useState<HouseholdView | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const [form, setForm] = useState<{ id: number | null; v: typeof BLANK } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [sharing, setSharing] = useState<number | null>(null);
  const [vols, setVols] = useState<{ id: number; name: string; phone: string }[]>([]);
  const [mine, setMine] = useState<{ status: string; ack_by_name: string | null } | null>(null);
  const stopShare = useRef<(() => void) | null>(null);
  const token = person?.token;

  function stopSharing() {
    stopShare.current?.();
    stopShare.current = null;
    setSharing(null);
  }

  /** Keep sending the phone's position while the help request is open (only the latest point is kept; it is wiped when resolved). */
  function startSharing(requestId: number) {
    if (!token) return;
    stopSharing();
    setSharing(requestId);
    const startedAt = Date.now();
    stopShare.current = watchFix(
      (f) => {
        if (Date.now() - startedAt > 2 * 60 * 60 * 1000) return stopSharing();
        void call<unknown>({ token }, `/api/me/help/${requestId}/location`, "POST", { lat: f.lat, lon: f.lon, ...(f.accuracy != null ? { accuracy_m: f.accuracy } : {}) }).then((r) => {
          if (!r.ok && (r.status === 409 || r.status === 404)) stopSharing(); // resolved by the volunteer
        });
      },
      () => stopSharing(),
    );
  }

  useEffect(() => () => stopShare.current?.(), []);

  /** Help for the account holder ("self") or a dependant: send the location with it, then keep sharing it live. */
  async function pressHelp(subject: "self" | number, okText: string) {
    if (!token) return;
    setBusy("help");
    setMsg(null);
    const f = await getFix(6000, 120000);
    const r = await call<{ request_id?: number | null }>({ token }, "/api/me/safety", "POST", { subject, status: "help", ...(f ? { lat: f.lat, lon: f.lon, accuracy_m: f.accuracy ?? undefined } : {}) });
    setBusy("");
    if (!r.ok) return setMsg({ tone: "bad", text: r.detail || "That did not work." });
    setMsg({ tone: "good", text: f ? `${okText} Your live location is shared with your volunteer while this page stays open.` : `${okText} (Location is off, so no location was shared.)` });
    if (r.data?.request_id && f) startSharing(r.data.request_id);
    setTick((n) => n + 1);
  }

  useEffect(() => {
    if (!token) return;
    let alive = true;
    const run = async () => {
      const [v, m] = await Promise.all([call<{ volunteers: { id: number; name: string; phone: string }[] }>({ token }, "/api/me/volunteers"), call<{ items: { status: string; ack_by_name: string | null }[] }>({ token }, "/api/me/help")]);
      if (!alive) return;
      if (v.ok && v.data) setVols(v.data.volunteers);
      if (m.ok && m.data) setMine(m.data.items.find((x) => x.status !== "resolved") ?? null);
    };
    void run();
    const t = setInterval(run, 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [token, tick]);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    const run = async () => {
      const r = await call<HouseholdView>({ token }, "/api/me/household");
      if (!alive) return;
      if (r.ok && r.data) {
        setView(r.data);
        setLoadErr("");
      } else setLoadErr(r.status === 401 ? "Your sign-in code was not accepted. Sign in again." : r.detail);
    };
    void run();
    const t = setInterval(run, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [token, tick]);

  async function signIn() {
    setBusy("login");
    setMsg(null);
    const r = await pushApi<{ id: number; name: string; village_id: number; village?: string; language: string }>(ENGINE_URL, "/api/auth/login", { method: "POST", body: { token: code.trim() } });
    setBusy("");
    if (!r.ok || !r.data) return setMsg({ tone: "bad", text: r.status === 401 ? "That sign-in code is not valid." : r.detail });
    writeLocal(WEB_PERSON_KEY, JSON.stringify({ id: r.data.id, token: code.trim(), name: r.data.name, villageId: r.data.village_id, villageName: r.data.village ?? "", language: r.data.language }));
    setCode("");
  }

  async function act(key: string, path: string, method: string, body: unknown, ok: string) {
    if (!token) return;
    setBusy(key);
    setMsg(null);
    const r = await call<unknown>({ token }, path, method, body);
    setBusy("");
    if (!r.ok) return setMsg({ tone: "bad", text: r.detail || "That did not work." });
    setMsg({ tone: "good", text: ok });
    setTick((n) => n + 1);
  }

  async function saveForm() {
    if (!form) return;
    const v = form.v;
    const age = v.age.trim() === "" ? null : Number(v.age);
    if (!v.name.trim()) return setMsg({ tone: "bad", text: "Please enter a name." });
    if (age === null || !Number.isFinite(age) || age < 0 || age > 120) return setMsg({ tone: "bad", text: "Please enter an age from 0 to 120." });
    const body = { name: v.name.trim(), age_years: Math.round(age), relationship: v.relationship, phone_access: v.phone_access, notes: v.notes.trim() };
    await act("form", form.id ? `/api/me/dependants/${form.id}` : "/api/me/dependants", form.id ? "PATCH" : "POST", body, form.id ? "Saved." : `${v.name.trim()} was added to your household.`);
    setForm(null);
  }

  if (!ready) return null;
  if (!person) {
    return (
      <Panel title="Sign in to see your household" kicker="ನಿಮ್ಮ ಕುಟುಂಬ">
        <p className="text-sm text-muted">Use the sign-in code you got when you registered. New here? Register first, then come back.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input aria-label="Sign-in code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Your sign-in code" className="h-11 min-w-0 flex-1 rounded-lg border border-line-2 bg-panel-2 px-3 text-sm" autoComplete="off" />
          <Button variant="primary" size="lg" disabled={!code.trim() || busy === "login"} onClick={signIn}>
            Sign in
          </Button>
        </div>
        <Line msg={msg} />
        <p className="mt-3 text-sm">
          <Link href="/alerts" className="font-semibold text-bolt hover:underline">
            Register on this phone
          </Link>{" "}
          · or use the Minchu app.
        </p>
      </Panel>
    );
  }

  const inc = view?.incident ?? null;
  const live = inc?.status === "active";
  const unconfirmed = view?.dependants.filter((d) => d.status.status === "unconfirmed") ?? [];

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <div className={`rounded-xl border p-4 ${live ? "border-danger bg-danger/10" : "border-line bg-panel"}`}>
        {inc ? (
          <p className="text-sm font-semibold">
            <ShieldAlert className="mr-1.5 inline size-4 text-danger" aria-hidden />
            {live ? "Lightning alert active" : "Recent lightning alert (ended)"} in {inc.village} ({inc.level}). Please tell us who is safe.
          </p>
        ) : (
          <p className="text-sm text-muted">No lightning alert for your village right now. You can add or edit your family now; during an alert you tell us who is safe.</p>
        )}
      </div>
      {loadErr && <p className="text-sm text-danger">{loadErr}</p>}
      <Line msg={msg} />

      {(mine || sharing) && (
        <div className={`rounded-xl border p-4 ${mine?.status === "acknowledged" ? "border-good bg-good/10" : "border-danger bg-danger/10"}`} role="status" aria-live="polite">
          <p className="text-sm font-semibold">
            {mine?.status === "acknowledged" ? `${mine.ack_by_name ?? "Your volunteer"} has seen your help request and is coming.` : "Your help request was sent to your village volunteer."}
          </p>
          {sharing ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
              <MapPin className="size-3.5 text-good" aria-hidden /> Your live location is shared with your volunteer. Keep this page open.
              <Button size="sm" onClick={stopSharing}>
                Stop sharing
              </Button>
            </p>
          ) : (
            <p className="mt-1 text-xs text-faint">Your location is not being shared.</p>
          )}
        </div>
      )}

      <Panel title="Emergency" kicker="Call your village volunteer · ತುರ್ತು">
        {vols.length === 0 ? (
          <p className="text-sm text-muted">No volunteer is registered for your village yet. In an emergency call 112.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {vols.map((v) => (
              <a key={v.id} href={`tel:${v.phone}`} className="inline-flex h-11 items-center gap-2 rounded-lg bg-panel-3 px-4 text-sm font-semibold hover:bg-line-2">
                <Phone className="size-4" aria-hidden /> Call {v.name} <span className="text-xs font-normal text-faint">{v.phone}</span>
              </a>
            ))}
          </div>
        )}
        <div className="mt-2 flex gap-2">
          <a href="tel:112" className="inline-flex h-9 items-center rounded-lg bg-danger px-3 text-sm font-semibold text-white">
            Call 112
          </a>
          <a href="tel:108" className="inline-flex h-9 items-center rounded-lg border border-line-2 px-3 text-sm font-semibold">
            Ambulance 108
          </a>
        </div>
      </Panel>

      {view && (
        <Panel title={`You: ${view.owner.name}`} kicker="Account holder · ನೀವು" action={<StatusBadge label={view.owner.status.label} />}>
          <p className="text-xs text-faint">{sourceLine(view.owner.status)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" size="lg" disabled={!inc || busy === "self-safe"} onClick={() => act("self-safe", "/api/me/safety", "POST", { subject: "self", status: "safe" }, "Recorded: you are safe.")}>
              <Check className="size-4" /> I&apos;m safe · ನಾನು ಸುರಕ್ಷಿತ
            </Button>
            <Button
              variant="danger"
              size="lg"
              disabled={!inc || busy === "self-help"}
              onClick={() => window.confirm("Send a help request to your village volunteer?") && void pressHelp("self", "Help request sent to your village volunteer.")}
            >
              <HeartPulse className="size-4" /> I need help · ಸಹಾಯ ಬೇಕು
            </Button>
          </div>
          <p className="mt-2 text-xs text-faint">Marking yourself safe does not mark your family: confirm each person below.</p>
        </Panel>
      )}

      <Panel
        title="My dependants"
        kicker="Children, elders and anyone without a phone · ಕುಟುಂಬದವರು"
        action={
          <Button size="sm" variant="primary" onClick={() => setForm({ id: null, v: BLANK })}>
            <Plus className="size-3.5" /> Add
          </Button>
        }
      >
        {view && view.dependants.length === 0 && !form && (
          <p className="text-sm text-muted">
            <Users className="mr-1.5 inline size-4" aria-hidden />
            No one added yet. That is fine. Add children or older relatives so Minchu can account for them too. They do not need a phone or a login.
          </p>
        )}
        {unconfirmed.length > 1 && live && (
          <div className="mb-3">
            <Button variant="solid" disabled={busy === "all"} onClick={() => window.confirm(`Confirm all ${unconfirmed.length} unconfirmed family members are safe?`) && act("all", "/api/me/safety/family", "POST", { ids: unconfirmed.map((d) => d.id) }, "Recorded: they are safe (reported by you).")}>
              Everyone unconfirmed is safe ({unconfirmed.length})
            </Button>
          </div>
        )}
        <ul className="grid gap-3">
          {view?.dependants.map((d: Dependant) => (
            <li key={d.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-base font-semibold">
                    {d.seq}. {d.name}
                  </div>
                  <div className="text-xs text-muted">
                    {d.age !== null ? `${d.age} years` : "age not given"} · {d.relationship} · {PHONE_ACCESS.find((p) => p.key === d.phone_access)?.label}
                  </div>
                  {d.notes && <div className="mt-1 text-xs text-faint">Note: {d.notes}</div>}
                </div>
                <StatusBadge label={d.status.label} />
              </div>
              <p className="mt-1 text-xs text-faint">{STATUS_UI[d.status.label].how} · {sourceLine(d.status)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button disabled={!inc || busy === `s${d.id}`} onClick={() => act(`s${d.id}`, "/api/me/safety", "POST", { subject: d.id, status: "safe" }, `${d.name}: recorded safe (reported by you).`)}>
                  <Check className="size-4" /> Safe
                </Button>
                <Button
                  variant="danger"
                  disabled={!inc || busy === `h${d.id}`}
                  onClick={() => window.confirm(`Send a help request for ${d.name}?`) && void pressHelp(d.id, `Help request sent for ${d.name}.`)}
                >
                  Needs help
                </Button>
                <Button size="sm" onClick={() => setForm({ id: d.id, v: { name: d.name, age: d.age === null ? "" : String(d.age), relationship: d.relationship, phone_access: d.phone_access, notes: d.notes } })}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (!window.confirm(`Remove ${d.name} from your household? Past safety records are kept.`)) return;
                    void act(`r${d.id}`, `/api/me/dependants/${d.id}?confirm=${live ? "true" : "false"}`, "DELETE", undefined, `${d.name} was removed. Past records are kept.`);
                  }}
                >
                  <Trash2 className="size-3.5" /> Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>

        {form && (
          <form
            className="mt-4 grid gap-3 rounded-xl border border-bolt/40 bg-panel-2 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void saveForm();
            }}
          >
            <div className="text-sm font-semibold">{form.id ? "Edit dependant" : "Add a dependant"}</div>
            <label className="grid gap-1 text-xs text-muted">
              Full name
              <input value={form.v.name} onChange={(e) => setForm({ ...form, v: { ...form.v, name: e.target.value } })} maxLength={80} className="h-11 rounded-lg border border-line-2 bg-panel px-3 text-sm text-text" />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Age (years)
              <input value={form.v.age} inputMode="numeric" onChange={(e) => setForm({ ...form, v: { ...form.v, age: e.target.value.replace(/\D/g, "").slice(0, 3) } })} className="h-11 rounded-lg border border-line-2 bg-panel px-3 text-sm text-text" />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Relationship to you
              <select value={form.v.relationship} onChange={(e) => setForm({ ...form, v: { ...form.v, relationship: e.target.value } })} className="h-11 rounded-lg border border-line-2 bg-panel px-3 text-sm text-text">
                {RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="grid gap-1 text-xs text-muted">
              <legend>Phone</legend>
              <div className="flex flex-wrap gap-2">
                {PHONE_ACCESS.map((p) => (
                  <label key={p.key} className={`flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${form.v.phone_access === p.key ? "border-bolt bg-bolt/10 text-text" : "border-line-2 text-muted"}`}>
                    <input type="radio" name="phone_access" checked={form.v.phone_access === p.key} onChange={() => setForm({ ...form, v: { ...form.v, phone_access: p.key } })} />
                    {p.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="grid gap-1 text-xs text-muted">
              Anything a helper should know (optional, for example &quot;uses a wheelchair&quot;)
              <textarea value={form.v.notes} onChange={(e) => setForm({ ...form, v: { ...form.v, notes: e.target.value.slice(0, 300) } })} rows={2} className="rounded-lg border border-line-2 bg-panel px-3 py-2 text-sm text-text" />
            </label>
            <p className="text-[11px] text-faint">Only your village volunteer and the control room can see this. No phone number, email or login is needed for a dependant.</p>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="lg" disabled={busy === "form"}>
                Save
              </Button>
              <Button size="lg" onClick={() => setForm(null)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Panel>

      <ChangeVillage person={person} onMoved={() => setTick((n) => n + 1)} />

      <div className="flex items-center justify-between text-xs text-faint">
        <Pill>Signed in as {person.name}</Pill>
        <button className="underline" onClick={() => writeLocal(WEB_PERSON_KEY, null)}>
          Sign out on this phone
        </button>
      </div>
    </div>
  );
}
