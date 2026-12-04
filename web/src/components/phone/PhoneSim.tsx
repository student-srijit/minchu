"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Phone, PhoneOff, Send, Volume2, Zap, Loader2, Smartphone } from "lucide-react";
import { api, audioSrc, getAdminToken, WS_URL } from "@/lib/api";
import { cx, LANG_LABEL, LEVELS, STATUS_META } from "@/lib/format";
import type { DeliveryT, Level, Person } from "@/lib/types";
import { Button, Pill } from "@/components/ui";
import { useClock } from "@/lib/useClock";

interface IncomingCall {
  delivery_id: number;
  person_id: number;
  name: string;
  kind: string;
  level: string;
  text: string;
  lang: string;
  audio_url: string | null;
  village: string;
  village_kn: string;
  caller: string;
}

type PhoneState = "idle" | "ringing" | "talking" | "recorded" | "missed";

/** Classic two-tone ringtone + vibration, generated with WebAudio (no assets). */
function useRinger() {
  const ctxRef = useRef<AudioContext | null>(null);
  const timer = useRef<number | null>(null);
  const unlock = useCallback(() => {
    if (!ctxRef.current) ctxRef.current = new AudioContext();
    ctxRef.current.resume();
  }, []);
  const stop = useCallback(() => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    navigator.vibrate?.(0);
  }, []);
  const start = useCallback(() => {
    stop();
    const burst = () => {
      const ctx = ctxRef.current;
      navigator.vibrate?.([400, 200, 400]);
      if (!ctx) return;
      const t0 = ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "square";
        o.frequency.value = i % 2 ? 1320 : 1760;
        g.gain.setValueAtTime(0.0001, t0 + i * 0.13);
        g.gain.exponentialRampToValueAtTime(0.08, t0 + i * 0.13 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.13 + 0.12);
        o.connect(g).connect(ctx.destination);
        o.start(t0 + i * 0.13);
        o.stop(t0 + i * 0.13 + 0.13);
      }
    };
    burst();
    timer.current = window.setInterval(burst, 1800);
  }, [stop]);
  return { unlock, start, stop };
}

function speak(text: string, lang: string, onEnd: () => void) {
  const synth = window.speechSynthesis;
  if (!synth) return onEnd();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = { kn: "kn-IN", hi: "hi-IN", te: "te-IN", en: "en-IN" }[lang] ?? "en-IN";
  const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(u.lang.slice(0, 2)));
  if (voice) u.voice = voice;
  u.onend = onEnd;
  u.onerror = onEnd;
  synth.cancel();
  synth.speak(u);
}

export default function PhoneSim() {
  const [people, setPeople] = useState<Person[]>([]);
  const [personId, setPersonId] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const [state, setState] = useState<PhoneState>("idle");
  const [call, setCall] = useState<IncomingCall | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [log, setLog] = useState<{ t: string; text: string }[]>([]);
  const [sms, setSms] = useState<DeliveryT[]>([]);
  const [connected, setConnected] = useState(false);
  const [sending, setSending] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ringer = useRinger();
  const now = useClock();
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const addLog = (text: string) => setLog((l) => [{ t: new Date().toLocaleTimeString("en-IN", { hour12: false }), text }, ...l].slice(0, 40));

  // people list + initial selection from ?person=
  useEffect(() => {
    Promise.all([api.get<{ items: Person[] }>("/api/people?real=true&limit=200"), api.get<{ demo_person_id: number | null }>("/api/config")])
      .then(([r, cfg]) => {
        // demo people first (Basamma at the top), then everyone else
        const items = [...r.items].sort((a, b) => Number(b.id === cfg.demo_person_id) - Number(a.id === cfg.demo_person_id) || Number(b.is_demo) - Number(a.is_demo) || a.id - b.id);
        setPeople(items);
        const q = new URLSearchParams(window.location.search).get("person");
        const fromQ = q ? Number(q) : null;
        const fallback = cfg.demo_person_id ?? items.find((p) => p.is_demo && p.role !== "volunteer")?.id ?? items[0]?.id ?? null;
        setPersonId(fromQ && items.some((p) => p.id === fromQ) ? fromQ : fallback);
      })
      .catch(() => {});
  }, []);

  // websocket for this person
  useEffect(() => {
    if (!personId) return;
    let ws: WebSocket | null = null;
    let stop = false;
    let retry: number | undefined;
    const open = () => {
      // person topics need a credential; this page is operator-only, so it presents the operator token
      const admin = getAdminToken();
      ws = new WebSocket(`${WS_URL}?topics=phone:${personId}${admin ? `&admin=${encodeURIComponent(admin)}` : ""}`);
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!stop) retry = window.setTimeout(open, 1500);
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "call") {
          if (stateRef.current === "talking") return;
          setCall(msg as IncomingCall);
          setReply(null);
          setState("ringing");
          ringer.start();
          addLog(`Incoming call from ${msg.caller}`);
        } else if (msg.type === "delivery") {
          const d = msg.delivery as DeliveryT;
          if (d.channel === "sms" || d.channel === "whatsapp" || d.channel === "telegram") {
            setSms((s) => (s.some((x) => x.id === d.id) ? s.map((x) => (x.id === d.id ? d : x)) : [d, ...s].slice(0, 10)));
          }
          if (d.channel === "voice" && d.status === "no_answer" && stateRef.current === "ringing") {
            ringer.stop();
            setState("missed");
            addLog("Missed call - Minchu will retry");
          }
        }
      };
    };
    open();
    return () => {
      stop = true;
      if (retry) window.clearTimeout(retry);
      ws?.close();
      ringer.stop();
    };
  }, [personId]); // eslint-disable-line react-hooks/exhaustive-deps

  const person = people.find((p) => p.id === personId) ?? null;

  function playMessage(c: IncomingCall) {
    audioRef.current?.pause();
    const src = audioSrc(c.audio_url);
    if (src) {
      const a = new Audio(src);
      audioRef.current = a;
      a.play().catch(() => speak(c.text, c.lang, () => {}));
    } else {
      speak(c.text, c.lang, () => {});
    }
  }

  async function answer() {
    if (!call) return;
    ringer.stop();
    setState("talking");
    addLog("Answered");
    api.post(`/api/deliveries/${call.delivery_id}/answer`).catch(() => {});
    playMessage(call);
  }

  async function decline() {
    ringer.stop();
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    if (call && state === "ringing") {
      await api.post(`/api/deliveries/${call.delivery_id}/decline`).catch(() => {});
      addLog("Declined - Minchu will retry");
      setState("missed");
    } else {
      setState("idle");
    }
  }

  async function press(key: string) {
    if (state !== "talking" || !call) return;
    addLog(`Pressed ${key}`);
    if (key === "9") return playMessage(call);
    if (key !== "1" && key !== "2") return;
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    const res = await api.post<{ reply: string | null; audio_url: string | null }>(`/api/deliveries/${call.delivery_id}/respond`, { digit: key, via: "phone-simulator" });
    setReply(res.reply);
    setState("recorded");
    addLog(key === "1" ? "Marked SAFE" : "Asked for HELP");
    if (res.reply) {
      const src = audioSrc(res.audio_url);
      if (src) {
        const a = new Audio(src);
        audioRef.current = a;
        a.play().catch(() => {});
      } else speak(res.reply, call.lang, () => {});
    }
  }

  async function sendTest() {
    if (!personId) return;
    setSending(true);
    try {
      await api.post("/api/test-alert", { person_id: personId, level: "warning", eta: 20 });
      addLog("Test alert requested");
    } finally {
      setSending(false);
    }
  }

  const level = (call?.level ?? "warning") as Level;
  const meta = LEVELS[level] ?? LEVELS.warning;

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,auto)_minmax(0,1fr)] lg:items-start">
      {/* who is this phone */}
      <div className="space-y-3">
        <div className="rounded-2xl border border-line bg-panel p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">This phone belongs to</div>
          <select value={personId ?? ""} onChange={(e) => setPersonId(Number(e.target.value))} className="mt-2 h-10 w-full rounded-lg border border-line-2 bg-panel-2 px-2.5 text-sm outline-none focus:border-bolt">
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.village} {p.is_demo ? "(demo)" : ""}
              </option>
            ))}
          </select>
          {person && (
            <div className="mt-3 space-y-1.5 text-xs text-muted">
              <div className="font-kn text-base text-text">{person.name_kn || person.name}</div>
              <div>
                {person.role} · {person.village} ({person.taluk})
              </div>
              <div className="flex flex-wrap gap-1">
                <Pill>{LANG_LABEL[person.language] ?? person.language}</Pill>
                <Pill>{person.keypad_phone ? "keypad phone" : "smartphone"}</Pill>
                {person.channels.map((c) => (
                  <Pill key={c} tone="info">
                    {c}
                  </Pill>
                ))}
              </div>
              {person.notes && <p className="pt-1 text-faint">{person.notes}</p>}
            </div>
          )}
          <div className="mt-3 flex items-center justify-between">
            <span className={cx("inline-flex items-center gap-1.5 text-[11px]", connected ? "text-[#5fdc72]" : "text-faint")}>
              <span className={cx("size-1.5 rounded-full", connected ? "bg-good" : "bg-faint")} /> {connected ? "On the network" : "Connecting…"}
            </span>
            <Button size="sm" variant="ghost" onClick={sendTest} disabled={sending || !personId}>
              {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Test alert
            </Button>
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-panel p-4 text-xs leading-relaxed text-muted">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-text">
            <Smartphone className="size-3.5 text-bolt" /> Open on a real phone
          </div>
          Open <code className="rounded bg-panel-3 px-1 font-mono text-[11px]">/phone?person={personId ?? "ID"}</code> on any phone on the same Wi-Fi. When the storm reaches this person&apos;s village, the phone rings with the Kannada warning. This is a development tool: in production, people are alerted on Telegram and in the Minchu app, not by phone call.
        </div>
      </div>

      {/* the keypad phone */}
      <div className="mx-auto w-[300px]">
        <div className={cx("relative rounded-[44px] border border-[#2c3542] bg-linear-to-b from-[#232b36] to-[#141a22] p-5 shadow-[0_30px_80px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.06)]", state === "ringing" && "animate-ring-shake")}>
          <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-[#0b0f14]" />
          {/* screen */}
          <div className="relative h-[230px] overflow-hidden rounded-xl border-[3px] border-[#0b0f14] bg-[#9fb59a] p-3 font-mono text-[#1d2a1c] shadow-[inset_0_0_20px_rgba(0,0,0,0.25)]">
            <div className="flex items-center justify-between text-[10px]">
              <span>▂▄▆█ BSNL</span>
              <span>{now}</span>
              <span>▮▮▮▯</span>
            </div>
            {!armed ? (
              <div className="grid h-[180px] place-items-center text-center text-xs">
                <div>
                  <div className="mb-2 font-bold">Tap “Switch on” below</div>
                  <div className="opacity-75">so the phone can ring and speak</div>
                </div>
              </div>
            ) : state === "idle" ? (
              <div className="grid h-[180px] place-items-center text-center">
                <div>
                  <div className="text-2xl font-bold">{now}</div>
                  <div className="mt-1 font-kn text-sm">{person?.name_kn || person?.name}</div>
                  <div className="mt-3 text-[10px] opacity-70">Waiting for alerts…</div>
                </div>
              </div>
            ) : state === "ringing" ? (
              <div className="flex h-[180px] flex-col items-center justify-center text-center">
                <Phone className="mb-2 size-8 animate-bounce" />
                <div className="text-[11px] opacity-80">Incoming call</div>
                <div className="text-base font-bold">{call?.caller ?? "Minchu"}</div>
                <div className="mt-1 font-kn text-xs">ಮಿಂಚು ಎಚ್ಚರಿಕೆ ಸೇವೆ</div>
              </div>
            ) : state === "missed" ? (
              <div className="grid h-[180px] place-items-center text-center text-xs">
                <div>
                  <PhoneOff className="mx-auto mb-2 size-6" />
                  <div className="font-bold">1 missed call</div>
                  <div className="opacity-75">Minchu will call again</div>
                </div>
              </div>
            ) : (
              <div className="h-[180px] overflow-y-auto pt-1 text-[11px] leading-snug">
                <div className="mb-1 flex items-center gap-1 font-bold">
                  <Volume2 className="size-3" /> {state === "recorded" ? "Recorded ✓" : "On call · Minchu"}
                </div>
                <p className={cx(call?.lang !== "en" && "font-kn text-[12px]")}>{state === "recorded" && reply ? reply : call?.text}</p>
                {state === "talking" && <div className="mt-2 font-bold">1 = ಸುರಕ್ಷಿತ · 2 = ಸಹಾಯ · 9 = ಮತ್ತೆ</div>}
              </div>
            )}
          </div>
          {/* soft keys */}
          <div className="mt-4 grid grid-cols-3 items-center gap-3">
            <button
              onClick={() => (armed ? answer() : (ringer.unlock(), setArmed(true), addLog("Phone switched on")))}
              className={cx("h-11 rounded-2xl text-sm font-bold shadow-inner", armed ? "bg-[#1f8b3a] text-white disabled:opacity-40" : "bg-bolt text-bolt-ink")}
              disabled={armed && state !== "ringing"}
              aria-label={armed ? "Answer" : "Switch on"}
            >
              {armed ? <Phone className="mx-auto size-5" /> : "Switch on"}
            </button>
            <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#3a4552] bg-[#1b222c] text-[10px] text-faint">OK</div>
            <button onClick={decline} className="h-11 rounded-2xl bg-[#b3261e] text-white shadow-inner disabled:opacity-40" disabled={!armed || state === "idle"} aria-label="End call">
              <PhoneOff className="mx-auto size-5" />
            </button>
          </div>
          {/* keypad */}
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map((k) => {
              const hot = state === "talking" && (k === "1" || k === "2" || k === "9");
              return (
                <button
                  key={k}
                  onClick={() => press(k)}
                  className={cx(
                    "h-11 rounded-xl border text-lg font-semibold transition-all active:translate-y-px",
                    hot ? (k === "1" ? "border-[#0aac23] bg-[#0aac23]/20 text-[#7ff08f]" : k === "2" ? "border-[#e76624] bg-[#e76624]/20 text-[#ffb08a]" : "border-line-2 bg-[#222b37] text-text") : "border-[#2c3542] bg-[#1b222c] text-[#c5ced9]",
                  )}
                >
                  {k}
                  {k === "1" && hot && <span className="block text-[8px] font-normal leading-none">SAFE</span>}
                  {k === "2" && hot && <span className="block text-[8px] font-normal leading-none">HELP</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* transcript + inbox */}
      <div className="space-y-3">
        <div className="rounded-2xl border border-line bg-panel p-4">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Call transcript</div>
            {call && (
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: meta.color, color: meta.ink }}>
                {meta.icon} {meta.label}
              </span>
            )}
          </div>
          {call ? (
            <div className="mt-2 space-y-2">
              <p className={cx("text-[15px] leading-relaxed", call.lang !== "en" && "font-kn")}>{call.text}</p>
              <div className="text-xs text-faint">
                {call.village} {call.village_kn && <span className="font-kn">· {call.village_kn}</span>} · {LANG_LABEL[call.lang]}
              </div>
              {reply && <p className="rounded-lg bg-good/10 p-2.5 font-kn text-sm text-[#a6efb0]">{reply}</p>}
            </div>
          ) : (
            <p className="mt-2 text-sm text-faint">No call yet. Start the Sindhanur–Manvi storm on the command centre: Basamma&apos;s phone rings when the storm is about 30 minutes from her village.</p>
          )}
        </div>
        {sms.length > 0 && (
          <div className="rounded-2xl border border-line bg-panel p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Messages</div>
            <ul className="mt-2 space-y-2">
              {sms.map((m) => (
                <li key={m.id} className="rounded-lg bg-panel-2 p-2.5 text-sm">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-faint">
                    <span>{m.channel.toUpperCase()}</span>
                    <span>{STATUS_META[m.status]?.label ?? m.status}</span>
                  </div>
                  <p className="font-kn leading-relaxed">{m.text}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="rounded-2xl border border-line bg-panel p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
            <Zap className="size-3 text-bolt" /> Phone log
          </div>
          <ul className="mt-2 space-y-1 font-mono text-[11px] text-muted">
            {log.length === 0 && <li className="text-faint">–</li>}
            {log.map((l, i) => (
              <li key={i}>
                <span className="text-faint">{l.t}</span> {l.text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
