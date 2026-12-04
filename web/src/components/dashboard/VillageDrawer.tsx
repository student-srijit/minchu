"use client";

import { useEffect, useRef, useState } from "react";
import { AlarmClock, Building2, Loader2, MessageSquare, Pause, RadioTower, Sparkles, Users, Volume2, X } from "lucide-react";
import { api, audioSrc } from "@/lib/api";
import { useEngine } from "@/lib/store";
import { compact, cx, etaText, full, LANG_LABEL, LEVEL_BY_CODE } from "@/lib/format";
import type { VillageDetail } from "@/lib/types";
import { Button, LevelBadge, Pill } from "@/components/ui";
import ForecastClock from "@/components/ForecastClock";

interface Preview {
  text: string;
  english: string;
  audio_url: string | null;
  tts: string;
  ai: boolean;
  sms: string;
}

export function AudioButton({ src, label = "Listen" }: { src: string | null; label?: string }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => ref.current?.pause(), []);
  if (!src) return null;
  return (
    <Button
      size="sm"
      variant="solid"
      onClick={() => {
        if (!ref.current) {
          ref.current = new Audio(src);
          ref.current.onended = () => setPlaying(false);
        }
        if (playing) {
          ref.current.pause();
          setPlaying(false);
        } else {
          ref.current.currentTime = 0;
          ref.current.play().catch(() => setPlaying(false));
          setPlaying(true);
        }
      }}
    >
      {playing ? <Pause className="size-3.5" /> : <Volume2 className="size-3.5" />} {label}
    </Button>
  );
}

export default function VillageDrawer({ id, onClose, onDetail }: { id: number; onClose: () => void; onDetail?: (d: VillageDetail | null) => void }) {
  const [d, setD] = useState<VillageDetail | null>(null);
  const [lang, setLang] = useState("kn");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadingPrev, setLoadingPrev] = useState(false);
  const [useAi, setUseAi] = useState(false);
  const row = useEngine((s) => s.snapshot?.levels.find((r) => r[0] === id));
  const onDetailRef = useRef(onDetail);
  useEffect(() => {
    onDetailRef.current = onDetail;
  }, [onDetail]);

  // the parent remounts this component per village (key={id}), so state starts fresh
  useEffect(() => {
    let alive = true;
    api
      .get<VillageDetail>(`/api/villages/${id}`)
      .then((x) => {
        if (!alive) return;
        setD(x);
        onDetailRef.current?.(x);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => () => onDetailRef.current?.(null), []);

  const level = row ? LEVEL_BY_CODE[row[1]] : "clear";
  const eta = row ? row[2] : null;

  async function loadPreview() {
    setLoadingPrev(true);
    try {
      setPreview(await api.post<Preview>("/api/preview", { village_id: id, level: level === "danger" ? "danger" : "warning", eta: eta ?? 20, lang, use_ai: useAi }));
    } finally {
      setLoadingPrev(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">{d ? `${d.taluk} taluk · ${d.district}` : "Village"}</div>
          <h3 className="truncate font-display text-xl font-bold">{d?.name ?? "…"}</h3>
          {d?.name_kn && <div className="font-kn text-sm text-muted">{d.name_kn}</div>}
        </div>
        <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-panel-3 hover:text-text" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      {!d ? (
        <div className="grid flex-1 place-items-center">
          <Loader2 className="size-5 animate-spin text-faint" />
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <LevelBadge level={level} size="md" kn />
            {row && row[1] > 0 && <span className="text-sm text-muted">lightning {row[1] === 3 ? "striking nearby" : `in ${etaText(eta)}`}</span>}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-panel-2 p-2">
              <div className="tnum font-display text-lg font-semibold">{compact(d.population)}</div>
              <div className="text-[10px] text-faint">population{d.population_estimated ? " (est.)" : ""}</div>
            </div>
            <div className="rounded-lg bg-panel-2 p-2">
              <div className="tnum font-display text-lg font-semibold">{full(d.registered)}</div>
              <div className="text-[10px] text-faint">registered</div>
            </div>
            <div className="rounded-lg bg-panel-2 p-2">
              <div className="tnum font-display text-lg font-semibold">{d.people.volunteer ?? 0}</div>
              <div className="text-[10px] text-faint">volunteers</div>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <AlarmClock className="size-3.5" /> Field safety clock · next 24 h
            </div>
            <ForecastClock villageId={id} compact />
          </div>

          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <Building2 className="size-3.5" /> Nearest pucca shelter
            </div>
            {d.shelter ? (
              <>
                <div className="mt-1.5 text-sm font-medium">{d.shelter.name}</div>
                <div className="font-kn text-sm text-muted">{d.shelter_text.kn}</div>
                <div className="mt-1 text-xs text-faint">{d.shelter_text.en} · from OpenStreetMap</div>
              </>
            ) : (
              <div className="mt-1.5 text-sm text-muted">No mapped shelter within 3.5 km - alerts say “nearest pucca house or panchayat office”.</div>
            )}
          </div>

          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                <MessageSquare className="size-3.5" /> What villagers will receive
              </div>
              <div className="flex gap-1">
                {Object.entries(LANG_LABEL).map(([k, label]) => (
                  <button key={k} onClick={() => setLang(k)} className={cx("rounded px-1.5 py-0.5 text-[11px]", lang === k ? "bg-panel-3 text-text" : "text-faint")}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {preview ? (
              <div className="mt-2 space-y-2">
                <p className={cx("text-[14px] leading-relaxed", lang !== "en" && "font-kn")}>{preview.text}</p>
                {lang !== "en" && <p className="text-xs leading-relaxed text-faint">{preview.english}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <AudioButton src={audioSrc(preview.audio_url)} />
                  <Pill tone={preview.ai ? "bolt" : "neutral"}>{preview.ai ? "AI-polished" : "Safety template"}</Pill>
                  {preview.tts !== "none" && <Pill>voice: {preview.tts}</Pill>}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-faint">Preview the alert message and its voice note, with this village&apos;s real shelter and the current ETA.</p>
            )}
            <div className="mt-3 flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={loadPreview} disabled={loadingPrev}>
                {loadingPrev ? <Loader2 className="size-3.5 animate-spin" /> : <Volume2 className="size-3.5" />} Preview alert
              </Button>
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="accent-[#ffd23f]" />
                <Sparkles className="size-3 text-bolt" /> polish with AI (Groq)
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <Users className="size-3.5" /> Registered people
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Object.entries(d.people).map(([role, n]) => (
                <Pill key={role}>
                  {role} <b className="text-text">{n}</b>
                </Pill>
              ))}
            </div>
            {d.volunteers.length > 0 && (
              <div className="mt-2 text-xs text-muted">
                Mitra: {d.volunteers.map((v) => `${v.name}${v.notes ? ` (${v.notes})` : ""}`).join(", ")}
              </div>
            )}
          </div>

          {d.beacons.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-line bg-panel-2 p-3 text-sm">
              <RadioTower className="size-4 text-bolt" />
              {d.beacons.map((b) => (
                <a key={b.id} href={`/beacon/view?id=${encodeURIComponent(b.id)}`} target="_blank" className="underline decoration-line-2 underline-offset-4 hover:text-bolt">
                  {b.id}
                </a>
              ))}
              <span className="text-xs text-faint">village beacon</span>
            </div>
          )}

          {d.alerts.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">Alert history</div>
              <ul className="space-y-1">
                {d.alerts.map((a) => (
                  <li key={a.id} className="flex items-center justify-between rounded-md bg-panel-2 px-2.5 py-1.5 text-xs">
                    <LevelBadge level={a.level} />
                    <span className="text-faint">lead {a.eta_min ? `${Math.round(a.eta_min)} min` : "–"}</span>
                    <span className="tnum font-mono text-faint">{new Date(a.ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
