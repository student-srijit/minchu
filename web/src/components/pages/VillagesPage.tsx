"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { api } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { compact, cx, etaText, LEVEL_BY_CODE } from "@/lib/format";
import { LevelBadge, Pill } from "@/components/ui";
import VillageDrawer from "@/components/dashboard/VillageDrawer";

interface TalukRow {
  district: string;
  taluk: string;
  taluk_kn: string;
  villages: number;
  population: number;
}

export default function VillagesPage() {
  const villages = useEngine((s) => s.villages);
  const levels = useEngine((s) => s.snapshot?.levels);
  const [q, setQ] = useState("");
  const [taluk, setTaluk] = useState("");
  const [onlyRisk, setOnlyRisk] = useState(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [taluks, setTaluks] = useState<TalukRow[]>([]);

  useEffect(() => {
    api.get<{ taluks: TalukRow[] }>("/api/region").then((r) => setTaluks(r.taluks)).catch(() => {});
  }, []);

  const levelMap = useMemo(() => new Map((levels ?? []).map((r) => [r[0], r])), [levels]);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const out = [...villages.values()].filter(
      (v) => (!term || v.name.toLowerCase().includes(term) || v.name_kn.includes(q.trim())) && (!taluk || v.taluk === taluk) && (!onlyRisk || (levelMap.get(v.id)?.[1] ?? 0) > 0),
    );
    out.sort((a, b) => (levelMap.get(b.id)?.[1] ?? 0) - (levelMap.get(a.id)?.[1] ?? 0) || b.population - a.population);
    return out;
  }, [villages, q, taluk, onlyRisk, levelMap]);
  const PAGE = 60;
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex h-9 min-w-[240px] flex-1 items-center gap-2 rounded-lg border border-line-2 bg-panel-2 px-2.5 focus-within:border-bolt">
            <Search className="size-4 text-faint" />
            <input value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} placeholder={`Search ${villages.size.toLocaleString("en-IN")} villages`} className="w-full bg-transparent text-sm outline-none placeholder:text-faint" />
          </div>
          <select value={taluk} onChange={(e) => (setTaluk(e.target.value), setPage(0))} className="h-9 rounded-lg border border-line-2 bg-panel-2 px-2.5 text-sm">
            <option value="">All taluks</option>
            {taluks.map((t) => (
              <option key={t.taluk} value={t.taluk}>
                {t.taluk} ({t.district}) · {t.villages}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={onlyRisk} onChange={(e) => (setOnlyRisk(e.target.checked), setPage(0))} className="accent-[#ffd23f]" /> Under threat now
          </label>
          <span className="tnum ml-auto text-xs text-faint">{rows.length.toLocaleString("en-IN")} villages</span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-panel-2 text-left text-[11px] uppercase tracking-wider text-faint">
              <tr>
                <th className="px-3 py-2 font-semibold">Village</th>
                <th className="px-3 py-2 font-semibold">Taluk</th>
                <th className="px-3 py-2 text-right font-semibold">Population</th>
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((v) => {
                const r = levelMap.get(v.id);
                return (
                  <tr key={v.id} onClick={() => setSelected(v.id)} className={cx("cursor-pointer hover:bg-panel-2", selected === v.id && "bg-panel-2")}>
                    <td className="px-3 py-2">
                      <div className="font-medium">{v.name}</div>
                      {v.name_kn && <div className="font-kn text-xs text-faint">{v.name_kn}</div>}
                    </td>
                    <td className="px-3 py-2 text-muted">
                      {v.taluk} <span className="text-faint">· {v.district}</span>
                    </td>
                    <td className="tnum px-3 py-2 text-right text-muted">{compact(v.population)}</td>
                    <td className="px-3 py-2">
                      {r && r[1] > 0 ? (
                        <span className="inline-flex items-center gap-2">
                          <LevelBadge level={LEVEL_BY_CODE[r[1]]} /> <span className="text-xs text-faint">{etaText(r[2])}</span>
                        </span>
                      ) : (
                        <Pill>clear</Pill>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 text-xs text-muted">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-md border border-line-2 px-2.5 py-1 disabled:opacity-40">
            Previous
          </button>
          <span className="tnum">
            {page + 1} / {Math.max(1, Math.ceil(rows.length / PAGE))}
          </span>
          <button disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-line-2 px-2.5 py-1 disabled:opacity-40">
            Next
          </button>
        </div>
      </div>
      <div className="sticky top-4 h-[calc(100dvh-2rem)] overflow-hidden rounded-2xl border border-line bg-panel">
        {selected ? (
          <VillageDrawer key={selected} id={selected} onClose={() => setSelected(null)} />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-faint">Select a village to see its shelter, registered people, beacon and what its alert will sound like.</div>
        )}
      </div>
    </div>
  );
}
