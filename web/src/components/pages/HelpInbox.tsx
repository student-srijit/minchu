"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { MapPin, Phone } from "lucide-react";
import { useHydrated, useLocalString } from "@/lib/localStore";
import { WEB_PERSON_KEY, parseWebPerson } from "@/lib/webpush";
import { call } from "@/lib/household";
import VillageSearch from "@/components/VillageSearch";
import { Button, Empty, Panel, Pill, StatTile } from "@/components/ui";

interface Item {
  id: number;
  status: "open" | "acknowledged" | "resolved";
  age_min: number;
  village: string | null;
  person: { id: number; name: string; phone: string } | null;
  dependant: { id: number; name: string } | null;
  ack_by_name: string | null;
  location: { lat: number; lon: number; age_s: number | null; live: boolean; distance_km: number | null; maps_url: string } | null;
}

interface Inbox {
  counts: { open: number; acknowledged: number };
  items: Item[];
}

const ago = (s: number | null) => (s === null ? "" : s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`);
const callable = (p: string) => !!p && !p.startsWith("SIM-") && !p.includes("•");

/** The help inbox for the village volunteer (sign-in code) or the Boss (operator token): who needs help and where they are. */
export default function HelpInbox() {
  const ready = useHydrated();
  const operator = useLocalString("minchu-admin-token") !== "";
  return ready ? <Inner operator={operator} /> : null;
}

function Inner({ operator }: { operator: boolean }) {
  const raw = useLocalString(WEB_PERSON_KEY);
  const me = useMemo(() => parseWebPerson(raw), [raw]);
  const who = useMemo(() => (operator ? { operator: true } : { token: me?.token }), [operator, me?.token]);
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(null);
  const villageId = operator ? picked?.id : me?.villageId;
  const [data, setData] = useState<Inbox | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!villageId || (!operator && !me)) return;
    let alive = true;
    const run = async () => {
      const r = await call<Inbox>(who, `/api/village/help?village_id=${villageId}&status=open`);
      if (!alive) return;
      if (r.ok && r.data) {
        setData(r.data);
        setErr("");
      } else setErr(r.status === 403 ? "Only the volunteer of this village or the Boss can see help requests." : r.status === 401 ? "Your sign-in was not accepted." : r.detail);
    };
    void run();
    const t = setInterval(run, 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [villageId, who, operator, me, tick]);

  async function act(it: Item, what: "ack" | "resolve") {
    if (what === "resolve" && !window.confirm("Close this request? Only when the person is safe. Their shared location will be deleted.")) return;
    const r = await call<unknown>(who, `/api/village/help/${it.id}/${what}`, "POST", {});
    setMsg(r.ok ? (what === "ack" ? "Marked: you are coming. The person has been told." : "Closed. Their shared location was deleted.") : r.detail || "That did not work.");
    if (r.ok) setTick((n) => n + 1);
  }

  if (!operator && !me) {
    return (
      <Panel title="Volunteers and the Boss only" kicker="Help requests">
        <p className="text-sm text-muted">
          Volunteers: sign in with your code on{" "}
          <Link href="/household" className="font-semibold text-bolt hover:underline">
            the household page
          </Link>
          , then come back. The Boss: enter the operator token in{" "}
          <Link href="/settings" className="font-semibold text-bolt hover:underline">
            Settings
          </Link>
          .
        </p>
      </Panel>
    );
  }

  return (
    <div className="grid gap-4">
      {operator && (
        <Panel title="Choose a village" kicker="Boss view">
          <VillageSearch onPick={(v) => setPicked({ id: v.id, name: v.name })} />
          {picked && <p className="mt-2 text-sm text-muted">Showing {picked.name}.</p>}
        </Panel>
      )}
      {err && (
        <p className="text-sm text-danger" role="alert">
          {err}
        </p>
      )}
      {msg && (
        <p className="text-sm text-muted" role="status" aria-live="polite">
          {msg}
        </p>
      )}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="Waiting" value={data.counts.open} accent="text-danger" />
            <StatTile label="On the way" value={data.counts.acknowledged} accent="text-warn" />
          </div>
          {data.items.length === 0 && <Empty title="No one needs help right now">A request appears here the moment someone in the village presses I need help.</Empty>}
          <ul className="grid gap-3">
            {data.items.map((it) => (
              <li key={it.id} className={`rounded-xl border p-4 ${it.status === "open" ? "border-danger" : "border-warn"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-base font-semibold">{it.dependant ? `${it.dependant.name} (family of ${it.person?.name})` : it.person?.name}</div>
                    <div className="text-xs text-muted">Needs help · {it.age_min < 1 ? "just now" : `${Math.round(it.age_min)} min ago`}</div>
                  </div>
                  <Pill tone={it.status === "open" ? "bad" : "warn"}>{it.status === "open" ? "WAITING" : `${it.ack_by_name ?? "someone"} is coming`}</Pill>
                </div>
                <div className="mt-2 text-sm">
                  {it.location ? (
                    <span className={it.location.live ? "text-good" : "text-warn"}>
                      <MapPin className="mr-1 inline size-4" aria-hidden />
                      {it.location.live ? "Live" : "Last seen"} · updated {ago(it.location.age_s)}
                      {it.location.distance_km !== null ? ` · ${it.location.distance_km} km from the village centre` : ""} ·{" "}
                      <a href={it.location.maps_url} target="_blank" rel="noreferrer" className="font-semibold underline">
                        Open in maps
                      </a>
                    </span>
                  ) : (
                    <span className="text-faint">No location shared yet.</span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {it.person && callable(it.person.phone) ? (
                    <a href={`tel:${it.person.phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-bolt px-3 text-sm font-semibold text-bolt-ink">
                      <Phone className="size-4" aria-hidden /> Call {it.person.name}
                    </a>
                  ) : (
                    <span className="self-center text-xs text-faint">No phone number on file.</span>
                  )}
                  {it.status === "open" && (
                    <Button variant="solid" onClick={() => act(it, "ack")}>
                      I am coming
                    </Button>
                  )}
                  <Button onClick={() => act(it, "resolve")}>Resolve</Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
