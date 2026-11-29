"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Volume2, VolumeX } from "lucide-react";
import { api, WS_URL } from "@/lib/api";
import { cx, etaText, LEVELS } from "@/lib/format";
import type { Level } from "@/lib/types";

interface BeaconState {
  id: string;
  level: string;
  village: string;
  village_kn: string;
  eta_min: number | null;
  siren: boolean;
  pattern: "fast" | "slow" | "steady" | "off";
}

const MSG: Record<string, { kn: string; en: string }> = {
  clear: { kn: "ಎಲ್ಲವೂ ಸುರಕ್ಷಿತ", en: "No lightning threat" },
  watch: { kn: "ಗುಡುಗು ಸಹಿತ ಮಳೆ ಬರಬಹುದು - ಸಿದ್ಧರಾಗಿ", en: "Storm possible within the hour - be ready" },
  warning: { kn: "ಮಿಂಚು ಬರುತ್ತಿದೆ! ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಹೋಗಿ", en: "Lightning coming! Go to a pucca building" },
  danger: { kn: "ಸಿಡಿಲು ಬೀಳುತ್ತಿದೆ! ಒಳಗೇ ಇರಿ", en: "Lightning striking now! Stay inside" },
  all_clear: { kn: "ಅಪಾಯ ಕಳೆದಿದೆ", en: "All clear - danger has passed" },
};

function useSiren(on: boolean, fast: boolean, enabled: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!enabled || !on) return;
    if (!ctxRef.current) ctxRef.current = new AudioContext();
    const ctx = ctxRef.current;
    ctx.resume();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    o.type = "sawtooth";
    o.frequency.value = 760;
    lfo.frequency.value = fast ? 2.2 : 0.7;
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(o.frequency);
    g.gain.value = 0.05;
    o.connect(g).connect(ctx.destination);
    o.start();
    lfo.start();
    return () => {
      o.stop();
      lfo.stop();
    };
  }, [on, fast, enabled]);
}

export default function BeaconView() {
  const id = useSearchParams().get("id") ?? "";
  const [st, setSt] = useState<BeaconState | null>(null);
  const [sound, setSound] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!id) return;
    let ws: WebSocket | null = null;
    let stop = false;
    const poll = () => api.get<BeaconState>(`/api/beacons/${encodeURIComponent(id)}/state`).then(setSt).catch((e) => setErr(String(e.message ?? e)));
    poll();
    const iv = window.setInterval(poll, 4000);
    const open = () => {
      ws = new WebSocket(`${WS_URL}?topics=beacon:${id}`);
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === "beacon") setSt(m);
        if (m.type === "reset") poll();
      };
      ws.onclose = () => !stop && window.setTimeout(open, 2000);
    };
    open();
    return () => {
      stop = true;
      window.clearInterval(iv);
      ws?.close();
    };
  }, [id]);

  const level = ((st?.level ?? "clear") as Level) in LEVELS ? ((st?.level ?? "clear") as Level) : "clear";
  const meta = LEVELS[level];
  const color = level === "clear" ? "#1d2a38" : meta.color;
  useSiren(!!st?.siren, st?.pattern === "fast", sound);

  if (!id) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#06090d] px-6 text-center text-sm text-muted">
        <div>
          <p>No beacon selected.</p>
          <Link href="/beacon" className="mt-3 inline-block font-semibold text-bolt hover:underline">Choose a beacon</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#06090d] px-6 text-center">
      <div className="absolute inset-0 opacity-60" style={{ background: `radial-gradient(circle at 50% 42%, ${color}55 0%, transparent 60%)` }} />
      <Link href="/beacon" className="absolute left-4 top-4 flex items-center gap-1.5 text-xs text-faint hover:text-text">
        <ArrowLeft className="size-3.5" /> All beacons
      </Link>
      <button onClick={() => setSound((s) => !s)} className="absolute right-4 top-4 flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-text">
        {sound ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />} {sound ? "Siren on" : "Enable siren"}
      </button>

      <div className="relative">
        {(level === "warning" || level === "danger") && (
          <>
            <span className="absolute inset-0 rounded-full" style={{ border: `3px solid ${color}`, animation: "pulse-ring 1.4s ease-out infinite" }} />
            <span className="absolute inset-0 rounded-full" style={{ border: `3px solid ${color}`, animation: "pulse-ring 1.4s ease-out 0.7s infinite" }} />
          </>
        )}
        <div
          className={cx("relative size-[min(62vw,320px)] rounded-full border-[10px] border-[#11161d]", st?.pattern === "fast" && "animate-beacon-fast", st?.pattern === "slow" && "animate-beacon-slow")}
          style={{ background: `radial-gradient(circle at 38% 32%, #ffffffaa 0%, ${color} 28%, ${color} 60%, #000 140%)`, boxShadow: level === "clear" ? "none" : `0 0 120px 30px ${color}88` }}
        />
      </div>

      <div className="relative mt-10">
        <div className="font-kn text-3xl font-bold md:text-5xl" style={{ color: level === "clear" ? "#8b9bb0" : meta.color }}>
          {MSG[level]?.kn}
        </div>
        <div className="mt-2 text-base text-muted md:text-lg">{MSG[level]?.en}</div>
        {(level === "warning" || level === "watch") && st?.eta_min !== null && st?.eta_min !== undefined && (
          <div className="tnum mt-4 font-display text-5xl font-bold text-text">~{etaText(st.eta_min)}</div>
        )}
        <div className="mt-6 text-sm text-faint">
          {st ? (
            <>
              Beacon <b className="text-muted">{st.id}</b> · {st.village} <span className="font-kn">{st.village_kn}</span>
            </>
          ) : err ? (
            `Beacon unavailable: ${err}`
          ) : (
            "Connecting…"
          )}
        </div>
      </div>
    </div>
  );
}
