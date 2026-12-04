"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { AlarmClock, Bell, BellRing, Check, CircleCheck, Database, Download, ExternalLink, Hand, Loader2, MessageCircleQuestion, Satellite, Send, Smartphone, TriangleAlert, Zap } from "lucide-react";
import { api } from "@/lib/api";
import { useConfig, useIsAdmin } from "@/lib/config";
import { cx, full } from "@/lib/format";
import { useLocalString, writeLocal } from "@/lib/localStore";
import { APK_URL } from "@/components/landing/HeroActions";
import { Panel, Pill } from "@/components/ui";
import summary from "@/data/storm-history-summary.json";

const REPO = "https://github.com/student-srijit/minchu";
const SITE_FALLBACK = "https://minchu-web.onrender.com";
const BOT_FALLBACK = "Minchuhelpbot";
const STEPS_KEY = "minchu-judges-steps";

interface Health {
  ok: boolean;
  mode: string;
  villages: number;
}

function parseDone(raw: string): Record<string, boolean> {
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : {};
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function Qr({ value, label }: { value: string; label: string }) {
  return (
    <figure className="flex flex-col items-center gap-2">
      <div className="rounded-xl bg-white p-3">
        <QRCodeSVG value={value} size={132} level="M" />
      </div>
      <figcaption className="text-center text-xs text-muted">{label}</figcaption>
    </figure>
  );
}

function Tile({ label, value, tone = "neutral", sub }: { label: string; value: string; tone?: "good" | "warn" | "neutral"; sub?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3.5 py-3">
      <div className="text-[11px] font-medium text-muted">{label}</div>
      <div className={cx("mt-1 font-display text-lg font-semibold leading-tight", tone === "good" && "text-[#5fdc72]", tone === "warn" && "text-[#ffd06b]")}>{value}</div>
      {sub && <div className="mt-1 text-[11px] text-faint">{sub}</div>}
    </div>
  );
}

export default function JudgesPage() {
  const config = useConfig();
  const admin = useIsAdmin();
  const [health, setHealth] = useState<Health | null>(null);
  const [waking, setWaking] = useState(true);
  const [registered, setRegistered] = useState<number | null>(null);
  const doneRaw = useLocalString(STEPS_KEY);
  const done = useMemo(() => parseDone(doneRaw), [doneRaw]);
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

  // the free engine sleeps when idle: keep asking until it answers, and say so while it wakes
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ping = () => {
      api
        .get<Health>("/api/health")
        .then((h) => {
          if (!alive) return;
          setHealth(h);
          setWaking(false);
          api
            .get<{ coverage: { registered_real?: number; registered: number } }>("/api/stats")
            .then((r) => alive && setRegistered(r.coverage.registered_real ?? r.coverage.registered))
            .catch(() => {});
        })
        .catch(() => {
          if (alive) timer = setTimeout(ping, 5000);
        });
    };
    ping();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, []);

  const toggle = useCallback(
    (id: string) => {
      // an unreadable store just means ticks are not remembered: the checklist still works for this visit
      writeLocal(STEPS_KEY, JSON.stringify({ ...done, [id]: !done[id] }));
    },
    [done],
  );

  const bot = config?.telegram_bot || BOT_FALLBACK;
  const tgUrl = `https://t.me/${bot}?start=join`;
  const site = origin || SITE_FALLBACK;
  const groq = config?.integrations?.groq;
  const db = config?.integrations?.database;
  const wp = config?.integrations?.webpush;
  const mode = health?.mode ?? config?.mode;

  const steps: { id: string; icon: typeof Zap; title: string; time: string; body: ReactNode; action?: ReactNode }[] = [
    {
      id: "clock",
      icon: AlarmClock,
      title: "Try the Field safety clock",
      time: "30 seconds",
      body: "Type a village and read the next 24 hours of lightning risk, and when to be out of the field. Switch to Kannada and press Read aloud. It is a weather-model forecast, and the page says so.",
      action: (
        <Link href="/clock" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          Open the clock
        </Link>
      ),
    },
    {
      id: "ask",
      icon: MessageCircleQuestion,
      title: "Ask Minchu a question",
      time: "30 seconds",
      body: (
        <>
          Try “I am in an open field and I hear thunder. What should I do?” in any of four languages.{" "}
          {groq ? (groq.enabled ? "The AI (Groq, free tier) is on, so you get a written answer." : "The AI is off on this server right now, so you will see an answer from the built-in safety guide, and the page labels it as that.") : "The page says whether the AI or the built-in guide answered."}
        </>
      ),
      action: (
        <Link href="/ask" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          Ask a question
        </Link>
      ),
    },
    {
      id: "telegram",
      icon: Send,
      title: "Join by Telegram",
      time: "1 minute",
      body: "Scan the code, press Start, pick a language and your village. You become a real registered person (not demo data) and will get any drill or storm alert as a message with a Kannada voice note and I'm safe / Need help buttons.",
      action: (
        <a href={tgUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          t.me/{bot} <ExternalLink className="size-3.5" />
        </a>
      ),
    },
    {
      id: "webpush",
      icon: BellRing,
      title: "Get alerts on your phone, then watch a drill buzz it",
      time: "1 minute",
      body: (
        <>
          Open the Browser alerts page on your phone, register your village, allow notifications and send yourself a test. When the operator runs a drill, your phone shows a notification starting with <b className="text-text">DRILL</b> and two buttons: <b className="text-text">I&apos;m safe</b> and <b className="text-text">Need help</b>. No app and no account.{" "}
          {wp ? (wp.enabled ? "Browser alerts are switched on for this server." : "Browser alerts are not switched on for this server right now.") : "The page tells you if this server has browser alerts switched on."} On iPhone, add the site to the Home Screen first.
        </>
      ),
      action: (
        <Link href="/alerts" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          Get alerts on this phone
        </Link>
      ),
    },
    {
      id: "app",
      icon: Smartphone,
      title: "Install the Android app",
      time: "2 minutes",
      body: "Open the file and allow “Install unknown apps”. Register, then try Switch account: one phone can remember several people and switch between them with no code and no internet. The app also works offline.",
      action: (
        <a href={APK_URL} className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          <Download className="size-3.5" /> Download MinchuMitra.apk
        </a>
      ),
    },
    {
      id: "replay",
      icon: Satellite,
      title: "Watch a real storm replay",
      time: "operator only",
      body: (
        <>
          Only the operator can start drills, so that nobody can send alerts by accident. In the command centre the operator presses <b className="text-text">Run a drill</b> and picks a <b className="text-text">Real storm replay</b>: an actual 2025 or 2026 storm day from the open dataset, played through the live alert pipeline. Every message that reaches a registered phone starts with <b className="text-text">DRILL</b>. It is a reconstruction from model data, not observed strikes.{" "}
          {admin ? "This browser holds the operator token, so you can do it yourself." : "Ask the operator to run it while you watch your phone."}
        </>
      ),
      action: (
        <span className="inline-flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
            Open the command centre
          </Link>
          {!admin && (
            <Link href="/settings" className="text-sm text-muted hover:text-text">
              Operator sign-in
            </Link>
          )}
        </span>
      ),
    },
    {
      id: "data",
      icon: Database,
      title: "Open the data",
      time: "1 minute",
      body: `A free dataset of hourly thunderstorm indicators for 20 taluks: ${summary.thunderDays} thunder days, ${summary.widespreadDays} of them widespread, with two charts and the limits written down. Model-derived, not observed strikes.`,
      action: (
        <Link href="/data" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          Open data
        </Link>
      ),
    },
    {
      id: "source",
      icon: Zap,
      title: "Read the source",
      time: "any time",
      body: "Everything is open: the engine, this website, the Android app, the ESP32 siren firmware, the dataset and its build script, and the tests.",
      action: (
        <a href={REPO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
          github.com/student-srijit/minchu <ExternalLink className="size-3.5" />
        </a>
      ),
    },
  ];

  const finished = steps.filter((s) => done[s.id]).length;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Panel
        kicker="Live from the engine"
        title="Status right now"
        action={waking ? <Pill tone="warn"><Loader2 className="size-3 animate-spin" /> Waking the free server</Pill> : health?.ok ? <Pill tone="good">Online</Pill> : <Pill tone="bad">Offline</Pill>}
      >
        {waking && <p className="mb-3 text-xs text-muted">The engine runs on a free plan and sleeps when nobody is using it. The first request can take about a minute; this page keeps asking until it answers.</p>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Engine" value={waking ? "Waking…" : health?.ok ? "Running" : "Not answering"} tone={health?.ok ? "good" : "warn"} />
          <Tile label="Mode" value={mode ? (mode === "sim" ? "DRILL" : "LIVE") : "–"} sub={mode === "sim" ? "simulated storm; alerts say DRILL" : mode ? "real weather" : undefined} tone={mode === "sim" ? "warn" : "neutral"} />
          <Tile label="Villages" value={health ? full(health.villages) : "–"} sub="from OpenStreetMap" />
          <Tile label="People registered" value={registered === null ? "–" : full(registered)} sub={registered === 0 ? "none yet: you can be the first" : "real registrations only"} />
          <Tile label="Database" value={db ? (db.persistent ? "Persistent" : "Temporary") : "–"} tone={db ? (db.persistent ? "good" : "warn") : "neutral"} sub={db ? (db.persistent ? "registrations survive restarts" : "registrations are lost when the server restarts") : undefined} />
          <Tile label="Telegram bot" value={config ? (config.telegram_bot ? `@${config.telegram_bot}` : "Off") : "–"} tone={config?.telegram_bot ? "good" : config ? "warn" : "neutral"} />
          <Tile label="AI (Groq, free)" value={groq ? (groq.enabled ? "On" : "Off") : "–"} tone={groq?.enabled ? "good" : groq ? "warn" : "neutral"} sub={groq && !groq.enabled ? "answers come from the built-in guide" : undefined} />
          <Tile label="Browser alerts" value={wp ? (wp.enabled ? "On" : "Off") : "–"} tone={wp?.enabled ? "good" : wp ? "warn" : "neutral"} sub={wp?.enabled ? "no app needed" : wp ? "not switched on for this server" : undefined} />
          <Tile label="Alerts reach people by" value="Telegram, app, browser" sub="plus village sirens and volunteers" />
        </div>
      </Panel>

      <Panel kicker="Scan on your phone" title="Three codes">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          <Qr value={tgUrl} label={`Telegram alerts (@${bot})`} />
          <Qr value={APK_URL} label="Android app (APK)" />
          <Qr value={site} label="This website" />
        </div>
      </Panel>

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold">The tour</h2>
          <span className="text-xs text-muted" aria-live="polite">
            {finished} of {steps.length} done · ticks are saved on this device only
          </span>
        </div>
        <ol className="space-y-3">
          {steps.map((s, i) => {
            const Icon = s.icon;
            const isDone = !!done[s.id];
            return (
              <li key={s.id} className={cx("rounded-2xl border bg-panel p-4 transition-colors", isDone ? "border-good/40" : "border-line")}>
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggle(s.id)}
                    aria-pressed={isDone}
                    aria-label={`Mark step ${i + 1} ${isDone ? "not done" : "done"}`}
                    className={cx("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border", isDone ? "border-good bg-good text-white" : "border-line-2 text-transparent hover:border-bolt")}
                  >
                    <Check className="size-3.5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="inline-flex items-center gap-2 font-display text-base font-semibold">
                        <Icon className="size-4 text-bolt" aria-hidden /> {i + 1}. {s.title}
                      </h3>
                      <span className="text-[11px] text-faint">{s.time}</span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.body}</p>
                    {s.action && <div className="mt-2">{s.action}</div>}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <Panel kicker="In one minute" title="How it works">
        <ol className="grid gap-3 md:grid-cols-4">
          {[
            { icon: Satellite, t: "Detect", b: "Thunderstorm cells are tracked from live weather data and projected ahead along the wind." },
            { icon: Bell, t: "Decide", b: "Every village gets an ETA. A watch alerts volunteers and lights beacons; a warning alerts everyone registered there." },
            { icon: Send, t: "Reach", b: "A message and a spoken voice note name the nearest shelter, on Telegram and in the app. A village siren covers people without a smartphone." },
            { icon: Hand, t: "Confirm", b: "People tap I'm safe or Need help. Anyone who has not answered goes to the volunteer's check-on list." },
          ].map(({ icon: Icon, t, b }) => (
            <li key={t} className="rounded-xl bg-panel-2 p-3">
              <Icon className="size-4 text-bolt" aria-hidden />
              <div className="mt-1.5 font-semibold">{t}</div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{b}</p>
            </li>
          ))}
        </ol>
      </Panel>

      <Panel kicker="Said plainly" title="Honest limits">
        <ul className="space-y-2.5 text-sm text-muted">
          {[
            "Free by default. Alerts go out on Telegram and in the app, with village sirens and volunteer check-ons for everyone else. Minchu does not place ordinary phone calls or send SMS, because there is no free provider for them.",
            "The storm replays and the open dataset are model-derived reconstructions from Open-Meteo, not observed lightning strikes. Citizen reports are by people, not sensors.",
            groq ? (groq.enabled ? "Ask Minchu uses Groq's free AI tier. If it is unavailable, the page falls back to the built-in safety guide and says so." : "The AI is off on this server right now, so Ask Minchu and the brief use the built-in safety guide.") : "Ask Minchu falls back to the built-in safety guide when the AI is unavailable, and says so.",
            "Sign-in codes identify a person to the app but are not tied to a verified phone number. Add phone verification before onboarding real farmers at scale.",
            db ? (db.persistent ? "The database is persistent: registrations survive a restart." : "The database is temporary on this server, so registrations are lost when it restarts.") : "Registrations are kept in the engine's database.",
            "The engine and database run on free plans: after a quiet spell the first request is slow, because they have to wake up.",
          ].map((t) => (
            <li key={t} className="flex gap-2.5">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-[#ffd06b]" aria-hidden />
              <span>{t}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-faint">
          <CircleCheck className="size-3.5 text-good" aria-hidden /> Rehearsals are always labelled DRILL, so a drill can never be mistaken for a real warning.
        </p>
      </Panel>
    </div>
  );
}
