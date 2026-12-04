"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Download, FileText, Loader2, Printer, RefreshCw, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { compact, cx, dateTime, full } from "@/lib/format";
import type { StormT } from "@/lib/types";
import { Button, Empty, Pill } from "@/components/ui";

export default function ReportsPage() {
  const [storms, setStorms] = useState<StormT[]>([]);
  const [sel, setSel] = useState<StormT | null>(null);
  const [regen, setRegen] = useState(false);
  const eventsLen = useEngine((s) => s.events.filter((e) => e.kind === "report").length);

  useEffect(() => {
    api.get<StormT[]>("/api/storms").then((r) => {
      setStorms(r);
      if (r.length) api.get<StormT>(`/api/storms/${r[0].id}`).then(setSel).catch(() => {});
    }).catch(() => {});
  }, [eventsLen]);

  async function open(id: number) {
    setSel(await api.get<StormT>(`/api/storms/${id}`));
  }

  async function regenerate() {
    if (!sel) return;
    setRegen(true);
    try {
      setSel(await api.post<StormT>(`/api/storms/${sel.id}/report`));
    } finally {
      setRegen(false);
    }
  }

  function download() {
    if (!sel) return;
    const blob = new Blob([`# ${sel.title}\n\n${sel.summary_md}\n`], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `minchu-storm-${sel.id}.md`;
    a.click();
  }

  const st = (sel?.stats ?? {}) as Record<string, number | string | null | Record<string, number>>;
  const num = (k: string) => (typeof st[k] === "number" ? (st[k] as number) : null);

  return (
    <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <ul className="space-y-2">
        {storms.length === 0 && <Empty icon={<FileText className="size-6" />} title="No storms yet">A report is written automatically after the final all-clear of each storm, real or drill.</Empty>}
        {storms.map((s) => (
          <li key={s.id}>
            <button onClick={() => open(s.id)} className={cx("w-full rounded-xl border p-3 text-left transition-colors", sel?.id === s.id ? "border-bolt/60 bg-panel-2" : "border-line bg-panel hover:bg-panel-2")}>
              <div className="text-sm font-semibold leading-snug">{s.title}</div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-faint">
                {dateTime(s.started_at)} {s.ended_at ? "" : <Pill tone="warn">in progress</Pill>} {s.ai_generated && <Pill tone="bolt">AI</Pill>}
              </div>
            </button>
          </li>
        ))}
      </ul>
      {sel && (
        <article className="rounded-2xl border border-line bg-panel p-6 print:border-0 print:bg-white print:text-black">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-bolt">Post-storm report · {sel.mode === "sim" ? "drill" : "live event"}</div>
              <h2 className="mt-1 font-display text-2xl font-bold">{sel.title}</h2>
              <div className="mt-1 text-sm text-muted">
                {dateTime(sel.started_at)} → {sel.ended_at ? dateTime(sel.ended_at) : "ongoing"}
              </div>
            </div>
            <div className="flex gap-2 print:hidden">
              <Button size="sm" variant="ghost" onClick={regenerate} disabled={regen}>
                {regen ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Rewrite
              </Button>
              <Button size="sm" variant="ghost" onClick={download}>
                <Download className="size-3.5" /> .md
              </Button>
              <Button size="sm" variant="ghost" onClick={() => window.print()}>
                <Printer className="size-3.5" /> Print
              </Button>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              ["Villages alerted", full(num("villages_alerted"))],
              ["People alerted", compact(num("people_alerted"))],
              ["Confirmed safe", num("people_alerted") ? `${Math.round((100 * (num("confirmed_safe") ?? 0)) / (num("people_alerted") || 1))}%` : "–"],
              ["Median lead time", num("median_lead_time_min") !== null ? `${num("median_lead_time_min")} min` : "–"],
              ["Help requests", full(num("help_requests"))],
              ["Still unconfirmed", full(num("unconfirmed"))],
              ["Time to confirm", num("median_minutes_to_confirm") !== null ? `${num("median_minutes_to_confirm")} min` : "–"],
              ["Lightning strikes", full(num("strikes"))],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-panel-2 p-3">
                <div className="text-[11px] text-faint">{k}</div>
                <div className="tnum font-display text-lg font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
            {sel.ai_generated ? (
              <>
                <Sparkles className="size-3 text-bolt" /> Narrative written by AI (Groq, free) from the event data
              </>
            ) : (
              "Narrative generated from the event data (set GROQ_API_KEY, which is free, for an AI-written report)"
            )}
          </div>
          <div className="prose-report mt-4 max-w-3xl">
            <ReactMarkdown>{sel.summary_md || "_Report will be written after the final all-clear._"}</ReactMarkdown>
          </div>
        </article>
      )}
    </div>
  );
}
