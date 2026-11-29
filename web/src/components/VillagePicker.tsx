"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useEngine } from "@/lib/store";
import type { VillageLite } from "@/lib/types";

export default function VillagePicker({ value, onChange }: { value: number | null; onChange: (id: number) => void }) {
  const villages = useEngine((s) => s.villages);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const selected = value ? villages.get(value) : null;
  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [] as VillageLite[];
    const out: VillageLite[] = [];
    villages.forEach((v) => {
      if (v.name.toLowerCase().includes(term) || v.name_kn.includes(q.trim())) out.push(v);
    });
    return out.sort((a, b) => Number(!a.name.toLowerCase().startsWith(term)) - Number(!b.name.toLowerCase().startsWith(term)) || b.population - a.population).slice(0, 12);
  }, [q, villages]);
  return (
    <div className="relative">
      <div className="flex h-10 items-center gap-2 rounded-lg border border-line-2 bg-panel-2 px-2.5 focus-within:border-bolt">
        <Search className="size-4 text-faint" />
        <input
          value={open ? q : selected ? `${selected.name}${selected.name_kn ? " · " + selected.name_kn : ""} (${selected.taluk})` : q}
          onFocus={() => {
            setOpen(true);
            setQ("");
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search village (English or ಕನ್ನಡ)"
          className="w-full bg-transparent text-sm outline-none placeholder:text-faint"
        />
      </div>
      {open && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line-2 bg-panel-2 py-1 shadow-xl">
          {results.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(v.id);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-panel-3"
              >
                <span>
                  {v.name} <span className="font-kn text-xs text-faint">{v.name_kn}</span>
                </span>
                <span className="text-[11px] text-faint">{v.taluk}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
