"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useHydrated, useLocalString } from "@/lib/localStore";
import { call, sourceLine, type IndividualsSummary } from "@/lib/household";
import StatusBadge from "@/components/household/StatusBadge";
import Locked from "@/components/Locked";
import { Button, Empty, Panel, StatTile } from "@/components/ui";

interface AuditRow {
  id: number;
  ts: string;
  actor_type: string;
  action: string;
  subject_type: string;
  subject_id: number | null;
  detail: string;
}

/** The Boss's view: counts of INDIVIDUALS (account holders plus dependants), with drill-down district > taluk > village > household. */
export default function IndividualsPage() {
  const ready = useHydrated();
  const operator = useLocalString("minchu-admin-token") !== "";
  const [scope, setScope] = useState<{ district: string; taluk: string; village_id: number | null; label: string[] }>({ district: "", taluk: "", village_id: null, label: [] });
  const [data, setData] = useState<IndividualsSummary | null>(null);
  const [err, setErr] = useState("");
  const [rejected, setRejected] = useState(false);
  const [audit, setAudit] = useState<AuditRow[]>([]);

  useEffect(() => {
    if (!operator) return;
    let alive = true;
    const run = async () => {
      const qs = new URLSearchParams();
      if (scope.district) qs.set("district", scope.district);
      if (scope.taluk) qs.set("taluk", scope.taluk);
      if (scope.village_id) qs.set("village_id", String(scope.village_id));
      const [r, a] = await Promise.all([call<IndividualsSummary>({ operator: true }, `/api/ops/individuals?${qs}`), call<AuditRow[]>({ operator: true }, "/api/audit?limit=12")]);
      if (!alive) return;
      if (r.ok && r.data) {
        setData(r.data);
        setErr("");
        setRejected(false);
      } else {
        setRejected(r.status === 401);
        setErr(r.detail);
      }
      if (a.ok && a.data) setAudit(a.data);
    };
    void run();
    const t = setInterval(run, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [operator, scope]);

  if (!ready) return null;
  if (!operator || rejected) return <Locked title="The Boss's view is for operators" rejected={rejected} />;

  const inc = data?.incident;
  const reported = inc ? inc.self_reported_safe + inc.reported_safe_by_household : 0;

  return (
    <div className="grid gap-4">
      <nav aria-label="Where you are" className="flex flex-wrap items-center gap-1 text-sm">
        <Button size="sm" variant={scope.label.length ? "ghost" : "primary"} onClick={() => setScope({ district: "", taluk: "", village_id: null, label: [] })}>
          All districts
        </Button>
        {scope.label.map((l, i) => (
          <span key={l} className="flex items-center gap-1">
            <ChevronRight className="size-3.5 text-faint" aria-hidden />
            <Button
              size="sm"
              variant={i === scope.label.length - 1 ? "primary" : "ghost"}
              onClick={() => setScope((s) => ({ district: s.district, taluk: i >= 1 ? s.taluk : "", village_id: i >= 2 ? s.village_id : null, label: s.label.slice(0, i + 1) }))}
            >
              {l}
            </Button>
          </span>
        ))}
      </nav>
      {err && !rejected && <p className="text-sm text-danger">{err}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <StatTile label="Registered villagers" value={data.totals.registered_villagers} sub="account holders" />
            <StatTile label="Dependants" value={data.totals.dependants} sub="no phone or login needed" />
            <StatTile label="People covered" value={data.totals.people_covered} sub="every individual is counted once" accent="text-bolt" />
          </div>
          <Panel title="Safety right now" kicker={`${data.incident.villages_with_incident} village${data.incident.villages_with_incident === 1 ? "" : "s"} with a lightning alert · ${data.incident.individuals_in_incident} people`}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <StatTile label="Need help" value={data.incident.need_help} accent="text-danger" sub="reported, not yet checked" />
              <StatTile label="Verified needs help" value={data.incident.verified_needs_help} accent="text-danger" sub="a volunteer checked" />
              <StatTile label="Not confirmed" value={data.incident.unconfirmed} accent="text-warn" />
              <StatTile label="Self-reported safe" value={data.incident.self_reported_safe} accent="text-good" />
              <StatTile label="Safe, reported by family" value={data.incident.reported_safe_by_household} sub="not independently checked" />
              <StatTile label="Verified safe" value={data.incident.verified_safe} accent="text-good" sub="a volunteer checked" />
            </div>
            <p className="mt-2 text-xs text-faint">
              {reported} reported safe in total, {data.incident.verified_safe} of them independently verified. One person&apos;s answer is counted for that person only: a household answer never counts as several verified people.
            </p>
          </Panel>

          {data.level !== "household" ? (
            <Panel title={`By ${data.level}`} kicker="Click a row to look closer">
              {data.groups.length === 0 ? (
                <Empty title="Nobody registered here yet" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs text-faint">
                      <tr>
                        <th className="py-2 pr-3">{data.level}</th>
                        <th className="pr-3">Villagers</th>
                        <th className="pr-3">Dependants</th>
                        <th className="pr-3">Covered</th>
                        <th className="pr-3">Need help</th>
                        <th className="pr-3">Not confirmed</th>
                        <th>Verified safe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.groups.map((g) => (
                        <tr key={g.name} className="border-t border-line">
                          <td className="py-2 pr-3">
                            <button
                              className="font-semibold text-bolt hover:underline"
                              onClick={() =>
                                setScope((s) =>
                                  data.level === "district"
                                    ? { ...s, district: g.name, label: [g.name] }
                                    : data.level === "taluk"
                                      ? { ...s, taluk: g.name, label: [...s.label, g.name] }
                                      : { ...s, village_id: g.village_id, label: [...s.label, g.name] },
                                )
                              }
                            >
                              {g.name}
                            </button>
                          </td>
                          <td className="pr-3">{g.registered_villagers}</td>
                          <td className="pr-3">{g.dependants}</td>
                          <td className="pr-3">{g.people_covered}</td>
                          <td className="pr-3 font-semibold text-danger">{Number(g.NEED_HELP) + Number(g.VOLUNTEER_VERIFIED_NEEDS_HELP)}</td>
                          <td className="pr-3 text-warn">{g.UNCONFIRMED}</td>
                          <td>{g.VOLUNTEER_VERIFIED_SAFE}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          ) : (
            <Panel title="Households" kicker="Every individual, with how it is known">
              <ul className="grid gap-3">
                {(data.households ?? []).map((h) => (
                  <li key={h.owner_id} className="rounded-xl border border-line p-3">
                    <div className="text-sm font-semibold">Household of {h.owner_name}</div>
                    <ul className="mt-1 divide-y divide-line">
                      {h.people.map((p) => (
                        <li key={`${p.kind}${p.id}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                          <span>
                            {p.name} <span className="text-xs text-faint">{p.kind === "holder" ? "account holder" : p.relationship}</span>
                            <span className="block text-xs text-faint">{sourceLine(p.status)}</span>
                          </span>
                          <StatusBadge label={p.status.label} />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Households with unresolved family members" kicker="Follow up first">
            {data.unresolved_households.length === 0 ? (
              <Empty title="None right now" />
            ) : (
              <ul className="divide-y divide-line">
                {data.unresolved_households.map((u) => (
                  <li key={u.owner_id} className="py-2 text-sm">
                    <span className="font-semibold">{u.owner_name}</span> <span className="text-xs text-faint">· {u.village}</span>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {u.unresolved.map((x) => (
                        <span key={x.name + x.kind} className="inline-flex items-center gap-1 text-xs">
                          {x.name} <StatusBadge label={x.status} />
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Recent changes" kicker="Audit trail">
            {audit.length === 0 ? (
              <Empty title="Nothing recorded yet" />
            ) : (
              <ul className="divide-y divide-line text-xs">
                {audit.map((a) => (
                  <li key={a.id} className="py-1.5">
                    <span className="font-mono text-faint">{a.ts.slice(5, 16).replace("T", " ")}</span> · {a.actor_type} · <span className="font-semibold">{a.action}</span> {a.subject_type} {a.subject_id ?? ""} <span className="text-faint">{a.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
