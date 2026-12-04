"use client";

import { useEffect, useRef, useState } from "react";
import { AlarmClock, Loader2, RefreshCw, Sun, Table2, TriangleAlert, Volume2, Zap } from "lucide-react";
import { api, ApiError, audioSrc } from "@/lib/api";
import { cx, LANG_LABEL } from "@/lib/format";
import { datePart, FC_LEVELS, FC_ORDER, hourPart, loadLang, saveLang, SPEECH_LANG, sourceName } from "@/lib/forecast";
import type { ForecastT } from "@/lib/types";
import { Button } from "@/components/ui";

type Failure = { status: number; message: string };

function failureOf(e: unknown): Failure {
  if (e instanceof ApiError) {
    if (e.status === 404) return { status: 404, message: "This village is not in Minchu's list, or the forecast is not available on this server yet." };
    if (e.status === 503) return { status: 503, message: "No weather source answered just now, so Minchu has no forecast to show. Nothing is guessed. Please try again in a few minutes." };
    if (e.status === 429) return { status: 429, message: "Too many requests just now. Please wait a minute and try again." };
    return { status: e.status, message: "The forecast could not be loaded right now. Please try again in a moment." };
  }
  return { status: 0, message: "Cannot reach the Minchu server. It may be waking up (about a minute on the free plan). Please try again." };
}

const hm = (iso: string) => (iso ? iso.slice(11, 16) : "");

/**
 * The Field safety clock: the next 24 hours of lightning risk for one village, from a weather-model forecast.
 * It says plainly when to be out of the field. It is a forecast, never a report of observed lightning.
 */
export default function ForecastClock({ villageId, compact = false }: { villageId: number; compact?: boolean }) {
  const [data, setData] = useState<ForecastT | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [lang, setLang] = useState(() => (typeof window === "undefined" ? "kn" : loadLang()));
  const [table, setTable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [speakNote, setSpeakNote] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<ForecastT>(`/api/forecast?village_id=${villageId}`)
      .then((r) => {
        if (!alive) return;
        setData(r);
        setFailure(null);
      })
      .catch((e) => {
        if (alive) setFailure(failureOf(e));
      });
    return () => {
      alive = false;
    };
  }, [villageId, attempt]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    },
    [],
  );

  function retry() {
    setFailure(null);
    setData(null);
    setAttempt((a) => a + 1);
  }

  function pickLang(l: string) {
    setLang(l);
    saveLang(l);
    setSpeakNote(null);
  }

  async function readAloud(text: string) {
    if (speaking) return;
    setSpeaking(true);
    setSpeakNote(null);
    try {
      audioRef.current?.pause();
      const r = await api.post<{ audio_url: string | null; provider: string }>("/api/speak", { text, language: lang });
      const src = audioSrc(r.audio_url);
      if (!src) throw new Error("no audio");
      const a = new Audio(src);
      audioRef.current = a;
      a.onended = () => setSpeaking(false);
      a.onerror = () => setSpeaking(false);
      await a.play();
      return;
    } catch {
      // the server could not make audio: use the browser's own voice if it has one
      const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
      if (synth) {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = SPEECH_LANG[lang] ?? "en-IN";
        const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(u.lang.slice(0, 2)));
        if (voice) u.voice = voice;
        else setSpeakNote(`Your browser has no ${LANG_LABEL[lang] ?? lang} voice, so it may sound wrong or stay silent. The Minchu app speaks Kannada.`);
        u.onend = () => setSpeaking(false);
        u.onerror = () => setSpeaking(false);
        synth.speak(u);
        return;
      }
      setSpeakNote("Reading aloud is not available on this device or server right now.");
    }
    setSpeaking(false);
  }

  if (failure) {
    return (
      <div role="alert" className="rounded-xl border border-line bg-panel-2 p-4 text-sm">
        <div className="flex items-start gap-2 text-muted">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#ffd06b]" />
          <p>{failure.message}</p>
        </div>
        {failure.status !== 404 && (
          <Button size="sm" variant="ghost" className="mt-3" onClick={retry}>
            <RefreshCw className="size-3.5" /> Try again
          </Button>
        )}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-panel-2 p-4 text-sm text-muted" aria-live="polite">
        <Loader2 className="size-4 animate-spin" /> Loading the forecast…
      </div>
    );
  }

  const hours = data.hours;
  const sm = data.summary;
  const headline = sm.text?.[lang] || sm.text?.en || "";
  const anyHigh = hours.some((h) => h.level === "high" || h.level === "severe");
  const barH = compact ? 44 : 72;
  const firstDate = hours.length ? datePart(hours[0].time_ist) : "";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Language">
          {Object.entries(LANG_LABEL).map(([k, label]) => (
            <button key={k} type="button" onClick={() => pickLang(k)} aria-pressed={lang === k} className={cx("rounded-md border px-2 py-1 text-xs", lang === k ? "border-bolt bg-bolt/10 text-bolt" : "border-line-2 text-muted hover:text-text")}>
              {label}
            </button>
          ))}
        </div>
        {headline && (
          <button type="button" onClick={() => readAloud(headline)} disabled={speaking} className="inline-flex items-center gap-1 rounded-md border border-line-2 px-2 py-1 text-xs font-semibold text-muted hover:text-text disabled:opacity-60">
            {speaking ? <Loader2 className="size-3 animate-spin" /> : <Volume2 className="size-3" />} Read aloud
          </button>
        )}
      </div>
      {speakNote && <p className="text-[11px] text-[#ffd06b]">{speakNote}</p>}

      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <p className={cx("leading-relaxed", compact ? "text-sm" : "text-base", lang === "kn" && "font-kn")} lang={lang}>
          {headline || "No summary available."}
        </p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {sm.leave_field_by ? (
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold" style={{ background: FC_LEVELS.high.color, color: FC_LEVELS.high.ink }}>
              <AlarmClock className="size-3.5" /> Be out of the field by {sm.leave_field_by}
            </span>
          ) : !anyHigh ? (
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold" style={{ background: FC_LEVELS.low.color, color: FC_LEVELS.low.ink }}>
              <span aria-hidden>{FC_LEVELS.low.icon}</span> No high-risk hours in the next 24 h
            </span>
          ) : null}
          {sm.best_window && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-panel-3 px-2.5 py-1 text-muted">
              <Sun className="size-3.5 text-bolt" /> Best time to work: <b className="text-text">{sm.best_window.start}–{sm.best_window.end}</b>
            </span>
          )}
          {sm.safe_until && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-panel-3 px-2.5 py-1 text-muted">
              Low risk until <b className="text-text">{sm.safe_until}</b>
            </span>
          )}
          {sm.peak && sm.peak.level !== "low" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-panel-3 px-2.5 py-1 text-muted">
              <Zap className="size-3.5 text-bolt" /> Peak risk <b className="text-text">{hm(sm.peak.time_ist)}</b> · {FC_LEVELS[sm.peak.level].icon} {FC_LEVELS[sm.peak.level].label}
            </span>
          )}
        </div>
      </div>

      <div>
        <div className="flex items-end gap-px" style={{ height: barH + 22 }} role="img" aria-label={`Lightning risk by hour for the next ${hours.length} hours. ${hours.map((h) => `${hourPart(h.time_ist)}:00 ${FC_LEVELS[h.level].label}${h.thunder ? ", thunder forecast" : ""}`).join("; ")}.`}>
          {hours.map((h, i) => {
            const meta = FC_LEVELS[h.level] ?? FC_LEVELS.low;
            const height = Math.max(8, Math.round(Math.min(1, Math.max(0, h.risk)) * barH));
            const newDay = i > 0 && datePart(h.time_ist) !== datePart(hours[i - 1].time_ist);
            return (
              <div key={h.time_ist} className={cx("flex min-w-0 flex-1 flex-col items-center justify-end", newDay && "border-l border-dashed border-line-2")} title={`${hourPart(h.time_ist)}:00 · ${meta.label} risk${h.thunder ? " · thunder forecast" : ""}${h.precip_mm != null ? ` · rain ${h.precip_mm} mm` : ""}`}>
                <span aria-hidden className="text-[9px] leading-none" style={{ color: meta.color }}>
                  {h.thunder ? "⚡" : meta.icon}
                </span>
                <div className="mt-0.5 w-full rounded-t-[3px]" style={{ height, background: meta.color }} />
                <span className={cx("mt-0.5 h-3 text-[9px] leading-3 text-faint", i % (compact ? 6 : 3) !== 0 && "invisible")}>{hourPart(h.time_ist)}</span>
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-faint">
          <span>Now</span>
          {hours.length > 0 && datePart(hours[hours.length - 1].time_ist) !== firstDate && <span>Tomorrow →</span>}
          <span>Hours are IST</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
          {FC_ORDER.map((l) => (
            <span key={l} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm" style={{ background: FC_LEVELS[l].color }} />
              <span aria-hidden className="text-faint">{FC_LEVELS[l].icon}</span>
              {FC_LEVELS[l].label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden>⚡</span> thunder forecast
          </span>
        </div>
      </div>

      {!compact && (
        <div>
          <button type="button" onClick={() => setTable((t) => !t)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-bolt hover:underline" aria-expanded={table}>
            <Table2 className="size-3.5" /> {table ? "Hide the table" : "Show as table"}
          </button>
          {table && (
            <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-line">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-panel-3 text-faint">
                  <tr>
                    <th className="px-2.5 py-1.5 font-semibold">Time (IST)</th>
                    <th className="px-2.5 py-1.5 font-semibold">Risk</th>
                    <th className="px-2.5 py-1.5 font-semibold">Thunder</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">CAPE</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">Rain mm</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">Temp °C</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">Gust km/h</th>
                  </tr>
                </thead>
                <tbody>
                  {hours.map((h) => (
                    <tr key={h.time_ist} className="border-t border-line">
                      <td className="tnum px-2.5 py-1 font-mono">{h.time_ist.slice(5, 10)} {hm(h.time_ist)}</td>
                      <td className="px-2.5 py-1">
                        <span aria-hidden>{FC_LEVELS[h.level].icon}</span> {FC_LEVELS[h.level].label} <span className="text-faint">({Math.round(h.risk * 100)}%)</span>
                      </td>
                      <td className="px-2.5 py-1">{h.thunder ? "Yes" : "No"}</td>
                      <td className="tnum px-2.5 py-1 text-right">{h.cape ?? "–"}</td>
                      <td className="tnum px-2.5 py-1 text-right">{h.precip_mm ?? "–"}</td>
                      <td className="tnum px-2.5 py-1 text-right">{h.temp_c ?? "–"}</td>
                      <td className="tnum px-2.5 py-1 text-right">{h.gust_kmh ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-faint">
        <b className="text-muted">A model forecast, not observed lightning.</b> Source: {sourceName(data.source)}, updated {hm(data.generated_at)} IST. {data.source === "met.no" ? "This source has no storm-energy (CAPE) data, so the risk is coarser. " : ""}If thunder is heard, go indoors: do not wait for this clock.
      </p>
    </div>
  );
}
