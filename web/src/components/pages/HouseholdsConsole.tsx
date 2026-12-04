"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Phone, ShieldCheck, TriangleAlert } from "lucide-react";
import { useHydrated, useLocalString } from "@/lib/localStore";
import { WEB_PERSON_KEY, parseWebPerson } from "@/lib/webpush";
import { call, sourceLine, STATUS_UI, type HouseholdRow, type Individual, type VillageHouseholds } from "@/lib/household";
import StatusBadge from "@/components/household/StatusBadge";
import VillageSearch from "@/components/VillageSearch";
import { Button, Empty, Panel, Pill, StatTile } from "@/components/ui";

type Filter = "" | "unresolved" | "help" | "unconfirmed";
type Target = { kind: "person" | "dependant"; id: number; name: string } | null;

/** The village's households, every individual separately: for the village volunteer (sign-in code) or the Boss (operator token). */
export default function HouseholdsConsole() {
  const ready = useHydrated();
  const adminRaw = useLocalString("minchu-admin-token");
  const personRaw = useLocalString(WEB_PERSON_KEY);
  const person = useMemo(() => parseWebPerson(personRaw), [personRaw]);
  const operator = adminRaw !== "";
  const who = useMemo(() => (operator ? { operator: true } : { token: person?.token }), [operator, person?.token]);
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(null);
  const villageId = operator ? picked?.id : person?.villageId;
  const [data, setData] = useState<VillageHouseholds | null>(null);
  const [err, setErr] = useState<{ status: number; text: string } | null>(null);
  const [filter, setFilter] = useState<Filter>("");
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(0);
  const [target, setTarget] = useState<Target>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!villageId || (!operator && !person)) return;
    let alive = true;
    const run = async () => {
      const status = filter === "help" ? "help" : filter === "unconfirmed" ? "unconfirmed" : "";
      const r = await call<VillageHouseholds>(who, `/api/households?village_id=${villageId}&status=${status}&q=${encodeURIComponent(q.trim())}`);
      if (!alive) return;
      if (r.ok && r.data) {
        setData(r.data);
        setErr(null);
      } else setErr({ status: r.status, text: r.detail });
    };
    void run();
    const t = setInterval(run, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [villageId, who, operator, person, filter, q, tick]);

  async function act(path: string, body: unknown, ok: string) {
    const r = await call<unknown>(who, path, "POST", body);
    setMsg(r.ok ? ok : r.detail || "That did not work.");
    if (r.ok) {
      setNote("");
      setTarget(null);
      setTick((n) => n + 1);
    }
  }

  if (!ready) return null;
  if (!operator && !person) {
    return (
      <Panel title="Volunteers and the Boss only" kicker="Village households">
        <p className="text-sm text-muted">
          Volunteers: sign in with your code on{" "}
          <Link href="/household" className="font-semibold text-bolt hover:underline">
            the household page
          </Link>
          , then come back here. The Boss: enter the operator token in{" "}
          <Link href="/settings" className="font-semibold text-bolt hover:underline">
            Settings
          </Link>
          .
        </p>
      </Panel>
    );
  }

  const rows = (data?.households ?? []).filter((h) => (filter === "unresolved" ? h.unresolved : true));
  const verifyPath = target ? (target.kind === "dependant" ? `/api/dependants/${target.id}/verify` : `/api/people/${target.id}/verify`) : "";

  return (
    <div className="grid gap-4">
      {operator && (
        <Panel title="Choose a village" kicker="Boss view">
          <VillageSearch onPick={(v) => setPicked({ id: v.id, name: v.name })} placeholder="Search a village (English or ಕನ್ನಡ)" />
          {picked && <p className="mt-2 text-sm text-muted">Showing {picked.name}.</p>}
        </Panel>
      )}
      {!villageId && operator && <Empty title="Pick a village to see its households" />}
      {err && (
        <p className="text-sm text-danger" role="alert">
          {err.status === 403 ? "Only the volunteer of this village or the Boss can see this." : err.status === 401 ? "Your sign-in was not accepted." : err.text}
        </p>
      )}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatTile label="Households" value={data.counts.households} />
            <StatTile label="People" value={data.counts.individuals} sub="holders + dependants" />
            <StatTile label="Need help" value={data.counts.need_help} accent="text-danger" />
            <StatTile label="Not confirmed" value={data.counts.unconfirmed} accent="text-warn" />
            <StatTile label="Safe" value={data.counts.safe} accent="text-good" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["", "unresolved", "help", "unconfirmed"] as Filter[]).map((f) => (
              <Button key={f || "all"} size="sm" variant={filter === f ? "primary" : "ghost"} onClick={() => setFilter(f)}>
                {f === "" ? "All" : f === "unresolved" ? `Unresolved (${data.counts.unresolved_households})` : f === "help" ? "Needs help" : "Not confirmed"}
              </Button>
            ))}
            <input aria-label="Search households" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" className="h-9 min-w-0 flex-1 rounded-lg border border-line-2 bg-panel-2 px-3 text-sm" />
            {data.incident ? <Pill tone={data.incident.status === "active" ? "bad" : "neutral"}>{data.incident.status === "active" ? "Alert active" : "Alert ended"} · {data.incident.level}</Pill> : <Pill>No recent alert</Pill>}
          </div>
          {msg && (
            <p role="status" aria-live="polite" className="text-sm text-muted">
              {msg}
            </p>
          )}
          {rows.length === 0 && <Empty title="No households match">Households appear here when villagers register (and add family).</Empty>}
          <ul className="grid gap-3">
            {rows.map((h: HouseholdRow) => (
              <li key={h.owner_id} className={`rounded-xl border p-3 ${h.people.some((p) => p.status.status === "help") ? "border-danger" : "border-line"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-base font-semibold">
                    Household of {h.owner_name} <span className="text-xs font-normal text-faint">· {h.dependants_count} dependant{h.dependants_count === 1 ? "" : "s"}</span>
                  </div>
                  {h.owner_phone && (
                    <a href={`tel:${h.owner_phone}`} className="inline-flex items-center gap-1 text-sm font-semibold text-bolt hover:underline">
                      <Phone className="size-4" aria-hidden /> Call {h.owner_name}
                    </a>
                  )}
                </div>
                <ul className="mt-2 divide-y divide-line">
                  {h.people.map((p: Individual) => (
                    <li key={`${p.kind}${p.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <div className="text-sm font-medium">
                          {p.name} <span className="text-xs font-normal text-faint">{p.kind === "holder" ? "account holder" : `${p.relationship ?? ""}${p.age != null ? `, ${p.age}` : ""}`}</span>
                        </div>
                        <div className="text-xs text-faint">
                          {sourceLine(p.status)}
                          {p.notes ? ` · note: ${p.notes}` : ""}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge label={p.status.label} />
                        <Button size="sm" onClick={() => (setTarget({ kind: p.kind === "holder" ? "person" : "dependant", id: p.id, name: p.name }), setNote(""))}>
                          Check / note
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}

      {target && (
        <div role="dialog" aria-label={`Record a check for ${target.name}`} className="fixed inset-x-0 bottom-0 z-40 border-t border-line-2 bg-panel p-4 shadow-2xl md:inset-x-auto md:bottom-4 md:right-4 md:w-[26rem] md:rounded-xl md:border">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">{target.name}</div>
            <button className="text-xs underline" onClick={() => setTarget(null)}>
              Close
            </button>
          </div>
          <p className="mt-1 text-xs text-faint">Only record a check if you have really seen the person, and only if it is safe for you to go. This is kept apart from what the family reported.</p>
          <textarea aria-label="Note" value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} rows={2} placeholder="What you saw or did (optional)" className="mt-2 w-full rounded-lg border border-line-2 bg-panel-2 px-3 py-2 text-sm" />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => act(verifyPath, { status: "safe", note }, `${target.name}: verified safe.`)}>
              <ShieldCheck className="size-4" /> Verified safe
            </Button>
            <Button variant="danger" onClick={() => act(verifyPath, { status: "help", note }, `${target.name}: verified needs help.`)}>
              <TriangleAlert className="size-4" /> Verified needs help
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" disabled={!note.trim()} onClick={() => act("/api/field-notes", { subject_type: target.kind, subject_id: target.id, kind: "note", text: note }, "Note saved.")}>
              Save note
            </Button>
            <Button size="sm" disabled={!note.trim()} onClick={() => act("/api/field-notes", { subject_type: target.kind, subject_id: target.id, kind: "assistance", text: note }, "Assistance recorded.")}>
              Record help given
            </Button>
            <Button size="sm" variant="solid" disabled={!note.trim()} onClick={() => act("/api/field-notes", { subject_type: target.kind, subject_id: target.id, kind: "escalation", text: note }, "Escalated to the Boss.")}>
              Escalate to the Boss
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-faint">{STATUS_UI.VOLUNTEER_VERIFIED_SAFE.how}.</p>
        </div>
      )}
    </div>
  );
}
