"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { api } from "@/lib/api";
import type { SavedVillage } from "@/lib/forecast";

interface Hit extends SavedVillage {
  district: string;
}

/**
 * Village search that asks the engine (GET /api/villages/search), so it works on a phone without loading
 * all 1,490 villages or opening the live connection first.
 */
export default function VillageSearch({ onPick, placeholder = "Search your village (English or ಕನ್ನಡ)" }: { onPick: (v: SavedVillage) => void; placeholder?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; items: Hit[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .get<Hit[]>(`/api/villages/search?q=${encodeURIComponent(term)}&limit=10`)
        .then((items) => {
          if (!alive) return;
          setHits({ q: term, items });
          setFailed(false);
        })
        .catch(() => {
          if (alive) setFailed(true);
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [term]);

  const items = term.length >= 2 && hits && hits.q === term ? hits.items : [];
  const searching = term.length >= 2 && !failed && (!hits || hits.q !== term);

  return (
    <div className="relative">
      <div className="flex h-11 items-center gap-2 rounded-lg border border-line-2 bg-panel-2 px-3 focus-within:border-bolt">
        <Search className="size-4 text-faint" aria-hidden />
        <input
          role="combobox"
          aria-expanded={open && items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="Search your village"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full bg-transparent text-sm outline-none placeholder:text-faint"
        />
        {searching && <Loader2 className="size-4 animate-spin text-faint" aria-hidden />}
      </div>
      {failed && term.length >= 2 && <p className="mt-1.5 text-xs text-[#ffd06b]">Cannot reach the Minchu server right now. It may be waking up (about a minute on the free plan). Keep typing to try again.</p>}
      {!failed && term.length >= 2 && !searching && items.length === 0 && <p className="mt-1.5 text-xs text-faint">No village matches “{term}”. Try the spelling used on a map, or a nearby town.</p>}
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line-2 bg-panel-2 py-1 shadow-xl">
          {items.map((v) => (
            <li key={v.id} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick({ id: v.id, name: v.name, name_kn: v.name_kn, taluk: v.taluk });
                  setQ("");
                  setHits(null);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-panel-3"
              >
                <span className="min-w-0 truncate">
                  {v.name} <span className="font-kn text-xs text-faint">{v.name_kn}</span>
                </span>
                <span className="shrink-0 text-[11px] text-faint">
                  {v.taluk}, {v.district}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
