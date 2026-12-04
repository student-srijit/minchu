import Link from "next/link";
import { AlarmClock, ArrowRight, Bell, BellRing, Building2, Check, CloudLightning, Cpu, Database, FileText, Hand, Languages, MessageCircleQuestion, RadioTower, Satellite, Send, ShieldCheck, Smartphone, Users, X, Zap } from "lucide-react";
import { Logo } from "@/components/AppShell";
import HeroVisual from "@/components/landing/HeroVisual";
import HeroActions from "@/components/landing/HeroActions";
import LiveCounters from "@/components/landing/LiveCounters";
import LiveStatus from "@/components/landing/LiveStatus";

const STEPS = [
  {
    icon: Satellite,
    title: "Detect",
    kn: "ಪತ್ತೆ",
    body: "Thunderstorm cells are tracked from live Open-Meteo data (or a lightning sensor feed) and projected 75 minutes ahead along the steering wind.",
  },
  {
    icon: Bell,
    title: "Decide",
    kn: "ನಿರ್ಧಾರ",
    body: "Every village gets an ETA. Watch (≤60 min) alerts volunteers and lights beacons amber. Warning (≤30 min) alerts everyone registered. Farmers aren't disturbed for storms that never arrive.",
  },
  {
    icon: Send,
    title: "Reach",
    kn: "ತಲುಪು",
    body: "A Telegram alert in Kannada, Hindi or Telugu, with a spoken voice note, names the nearest pucca building and its direction. The Minchu app and a browser notification (no install) reach people too. A village siren covers people without a smartphone.",
  },
  {
    icon: Hand,
    title: "Confirm",
    kn: "ದೃಢೀಕರಣ",
    body: "Tap “I'm safe” or “Need help”. No answer after three tries puts the person on the village volunteer's check-on list. All clear only after 30 quiet minutes.",
  },
  {
    icon: FileText,
    title: "Report",
    kn: "ವರದಿ",
    body: "After the final all-clear, the district office gets a report of who was reached, who needed help, and which villages still need a visit.",
  },
];

const GAP = [
  { label: "Forecast exists", app: true, minchu: true },
  { label: "Spoken alert for people who can't read", app: false, minchu: true },
  { label: "Says where to go, by name", app: false, minchu: true },
  { label: "Warns people with no smartphone (siren + volunteer)", app: false, minchu: true },
  { label: "Knows who is still out there", app: false, minchu: true },
  { label: "Free for everyone who receives it", app: true, minchu: true },
];

const STACK = [
  ["OpenStreetMap", "villages & shelters"],
  ["Open-Meteo", "live thunderstorm data"],
  ["MET Norway", "weather fallback"],
  ["Groq", "AI briefs, questions, Kannada speech-to-text (free)"],
  ["gTTS", "Kannada voice notes"],
  ["Telegram", "free alerts + buttons"],
  ["Neon Postgres", "persistent free database"],
  ["Expo", "Mitra volunteer app"],
  ["ESP32 + MQTT", "village beacons"],
];

export default function Home() {
  return (
    <div className="relative overflow-x-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[720px] bg-[radial-gradient(ellipse_at_70%_0%,rgba(255,210,63,0.10),transparent_60%),radial-gradient(ellipse_at_10%_30%,rgba(220,60,61,0.10),transparent_50%)]" />

      <header className="relative mx-auto flex max-w-7xl items-center justify-between px-5 py-5 md:px-8">
        <Logo />
        <nav className="hidden items-center gap-7 text-sm text-muted md:flex">
          <a href="#gap" className="hover:text-text">The gap</a>
          <a href="#how" className="hover:text-text">How it works</a>
          <a href="#basamma" className="hover:text-text">The farmer</a>
          <a href="#scale" className="hover:text-text">Scale</a>
          <Link href="/alerts" className="hover:text-text">Browser alerts</Link>
          <Link href="/clock" className="hover:text-text">Safety clock</Link>
          <Link href="/ask" className="hover:text-text">Ask Minchu</Link>
          <Link href="/data" className="hover:text-text">Open data</Link>
          <Link href="/judges" className="hover:text-text">For judges</Link>
        </nav>
        <Link href="/dashboard" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-bolt px-3.5 text-sm font-semibold text-bolt-ink hover:bg-[#ffe073]">
          Command centre <ArrowRight className="size-4" />
        </Link>
      </header>

      {/* hero */}
      <section className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-20 pt-8 md:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-14">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-line-2 bg-panel/80 px-3 py-1 text-xs text-muted">
            <CloudLightning className="size-3.5 text-bolt" /> Sustainability &amp; social impact · Udaya 2.0
          </div>
          <h1 className="mt-6 font-display text-[44px] font-extrabold leading-[1.02] tracking-tight md:text-[68px]">
            The lightning warning that <span className="relative whitespace-nowrap text-bolt">reaches the field.</span>
          </h1>
          <p className="mt-3 font-kn text-xl text-muted md:text-2xl">ಹೊಲದಲ್ಲಿರುವವರಿಗೂ ತಲುಪುವ ಮಿಂಚು ಎಚ್ಚರಿಕೆ</p>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#c3cfdc]">
            Lightning killed <b className="text-text">2,558 Indians in 2023</b>, more than any other natural hazard. The forecasts exist. The warning just never reaches the farmer standing in an open field with a keypad phone.
          </p>
          <HeroActions />
          <LiveStatus />
          <p className="mt-4 text-xs text-faint">Source: NCRB, Accidental Deaths &amp; Suicides in India 2023 (≈40% of all deaths from forces of nature).</p>
        </div>
        <HeroVisual />
      </section>

      {/* the gap */}
      <section id="gap" className="relative border-y border-line bg-[#0c1117]">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 md:px-8 lg:grid-cols-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-bolt">The insight</div>
            <h2 className="mt-3 font-display text-4xl font-bold leading-tight tracking-tight md:text-5xl">
              India can already see lightning coming. <span className="text-muted">The problem is the last step to the farmer.</span>
            </h2>
            <p className="mt-6 text-base leading-relaxed text-[#c3cfdc]">
              Karnataka runs a lightning sensor network and the Sidilu app. IMD runs Damini. But they are <b className="text-text">smartphone apps that show text</b>. The people lightning kills are farmers, farm labourers and shepherds in open fields at mid-day. They carry keypad phones, many cannot read, and they never open an app.
            </p>
            <p className="mt-4 text-base leading-relaxed text-[#c3cfdc]">Minchu doesn&apos;t try to forecast better. It makes sure the warning gets through, and checks that it did.</p>
          </div>
          <div className="self-center overflow-hidden rounded-2xl border border-line">
            <div className="grid grid-cols-[1fr_96px_96px] bg-panel-2 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-faint">
              <span />
              <span className="text-center">Apps today</span>
              <span className="text-center text-bolt">Minchu</span>
            </div>
            {GAP.map((g) => (
              <div key={g.label} className="grid grid-cols-[1fr_96px_96px] items-center border-t border-line bg-panel px-5 py-3.5 text-sm">
                <span>{g.label}</span>
                <span className="flex justify-center">{g.app ? <Check className="size-4 text-good" /> : <X className="size-4 text-[#ff8a8b]" />}</span>
                <span className="flex justify-center">
                  <Check className="size-4 text-bolt" />
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* persona */}
      <section id="basamma" className="mx-auto max-w-7xl px-5 py-20 md:px-8">
        <div className="grid gap-8 rounded-[28px] border border-line bg-linear-to-br from-panel to-[#0e141b] p-8 md:p-12 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-bolt">Designed for one person · an illustrative persona</div>
            <h2 className="mt-3 font-display text-4xl font-bold tracking-tight">
              Basamma, 46 <span className="font-kn text-2xl font-semibold text-muted">· ಬಸಮ್ಮ</span>
            </h2>
            <p className="mt-2 text-muted">A composite of the people lightning kills: a cotton farmer in a village like Jawalagera, Sindhanur taluk, Raichur district.</p>
            <ul className="mt-6 space-y-3 text-sm text-[#c3cfdc]">
              <li className="flex gap-3"><Smartphone className="size-4 shrink-0 text-faint" /> A ₹1,200 keypad phone. Her son&apos;s smartphone has Telegram, and volunteer Ravi knows who has none.</li>
              <li className="flex gap-3"><Languages className="size-4 shrink-0 text-faint" /> Speaks Kannada; reads slowly; no English.</li>
              <li className="flex gap-3"><CloudLightning className="size-4 shrink-0 text-faint" /> In an open field 6am–2pm, all monsoon. Pre-monsoon storms hit in the afternoon.</li>
              <li className="flex gap-3"><Building2 className="size-4 shrink-0 text-faint" /> The nearest pucca building is the Government Hospital, 350 m south-east.</li>
            </ul>
          </div>
          <div className="space-y-3">
            {[
              ["13:12", "Storm cell forms 50 km south-west, moving north-east at 38 km/h", "text-faint"],
              ["13:25", "Watch: village volunteer Ravi gets an app alert, beacon at the panchayat office turns amber", "text-[#ffd06b]"],
              ["13:26", "Warning: the family's Telegram buzzes with a Kannada voice note: lightning in ~30 min, go to the Government Hospital 350 m south-east", "text-[#f8b190]"],
              ["13:28", "Her son taps “I'm safe”. The taluk dashboard marks the household safe", "text-[#7ff08f]"],
              ["13:55", "Lightning strikes 4 km away. Beacon flashes red, siren on. Basamma is already inside", "text-[#ff8a8b]"],
              ["15:02", "No strikes within 15 km for 30 minutes. All-clear message: you can go back to the field", "text-[#7ff08f]"],
            ].map(([t, txt, cls]) => (
              <div key={t} className="flex gap-4 rounded-xl border border-line bg-bg/60 px-4 py-3">
                <span className={`tnum w-12 shrink-0 font-mono text-sm font-semibold ${cls}`}>{t}</span>
                <span className="text-sm text-[#c3cfdc]">{txt}</span>
              </div>
            ))}
            <p className="px-1 text-xs text-faint">An illustrated afternoon showing how Minchu is designed to work. The times and numbers are an example, not live data or a real person.</p>
          </div>
        </div>
      </section>

      {/* how */}
      <section id="how" className="border-y border-line bg-[#0c1117]">
        <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-bolt">How it works</div>
            <h2 className="mt-3 font-display text-4xl font-bold tracking-tight md:text-5xl">From storm cell to “I&apos;m safe” in minutes.</h2>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            {STEPS.map(({ icon: Icon, title, kn, body }, i) => (
              <div key={title} className="relative rounded-2xl border border-line bg-panel p-5">
                <div className="flex items-center justify-between">
                  <span className="grid size-10 place-items-center rounded-xl bg-bolt/10 text-bolt">
                    <Icon className="size-5" />
                  </span>
                  <span className="font-mono text-xs text-faint">0{i + 1}</span>
                </div>
                <h3 className="mt-4 font-display text-xl font-semibold">
                  {title} <span className="font-kn text-sm font-normal text-faint">{kn}</span>
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Send, t: "Telegram + voice note", d: "Free on any smartphone. A Kannada voice note, the nearest shelter and I'm safe / Need help buttons." },
              { icon: BellRing, t: "Browser alerts, no app", d: "Allow notifications on the website and any Android phone shows the alert with I'm safe / Need help buttons. Free, nothing to install." },
              { icon: RadioTower, t: "Village beacon", d: "₹400 ESP32 siren + light for labourers, children and anyone without a phone." },
              { icon: Users, t: "Minchu Mitra app", d: "Volunteers get the check-on list, mark people safe, and report strikes and damage." },
            ].map(({ icon: Icon, t, d }) => (
              <div key={t} className="flex gap-4 rounded-2xl border border-line bg-panel/60 p-5">
                <Icon className="size-5 shrink-0 text-bolt" />
                <div>
                  <div className="font-semibold">{t}</div>
                  <div className="mt-1 text-sm text-muted">{d}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* scale */}
      <section id="scale" className="mx-auto max-w-7xl px-5 py-20 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-bolt">Pilot region · reference data</div>
            <h2 className="mt-3 font-display text-4xl font-bold tracking-tight">Every village. Every shelter. Named.</h2>
            <p className="mt-3 text-muted">Real villages and buildings from OpenStreetMap, each with its own nearest safe building, so a warning can say exactly where to go.</p>
          </div>
          <Link href="/villages" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt hover:underline">
            Browse villages <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="mt-8">
          <LiveCounters />
        </div>
        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-line bg-panel p-6">
            <ShieldCheck className="size-5 text-bolt" />
            <h3 className="mt-3 font-display text-lg font-semibold">Safe by design</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">Hand-checked Kannada, Hindi and Telugu templates are the safety baseline. The AI (Groq, free) can polish the wording, but every AI message is checked for the minutes, the shelter and the reply buttons. If anything is missing, or the AI is off, the template is sent instead.</p>
          </div>
          <div className="rounded-2xl border border-line bg-panel p-6">
            <Cpu className="size-5 text-bolt" />
            <h3 className="mt-3 font-display text-lg font-semibold">Free to run, free to receive</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">Runs entirely on free and open services: OpenStreetMap, Open-Meteo, MET Norway, Telegram, Groq, Expo and a free Postgres database. Nothing is sent by paid SMS or phone call, so nobody pays per alert. A village beacon costs about ₹400.</p>
          </div>
          <div className="rounded-2xl border border-line bg-panel p-6">
            <Building2 className="size-5 text-bolt" />
            <h3 className="mt-3 font-display text-lg font-semibold">Who runs it</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">State disaster authorities and gram panchayats as the operators; crop insurers and CSR funds as payers. It plugs into the lightning data India already collects.</p>
          </div>
        </div>
        <div className="mt-10 flex flex-wrap gap-2">
          {STACK.map(([n, d]) => (
            <span key={n} className="rounded-full border border-line bg-panel px-3 py-1.5 text-xs">
              <b className="text-text">{n}</b> <span className="text-faint">· {d}</span>
            </span>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-16 md:px-8">
        <div className="grid gap-4 md:grid-cols-3">
          <Link href="/clock" className="group flex gap-4 rounded-2xl border border-line bg-panel p-6 hover:border-bolt/60">
            <AlarmClock className="size-6 shrink-0 text-bolt" />
            <div>
              <div className="font-display text-lg font-semibold">
                Field safety clock <span className="font-kn text-sm font-normal text-faint">ಹೊಲದ ಗಡಿಯಾರ</span>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-muted">Pick your village and see the next 24 hours of lightning risk, with a plain line like &ldquo;be out of the field by 2:30&rdquo;. Useful every day, not only in a storm.</p>
            </div>
          </Link>
          <Link href="/ask" className="group flex gap-4 rounded-2xl border border-line bg-panel p-6 hover:border-bolt/60">
            <MessageCircleQuestion className="size-6 shrink-0 text-bolt" />
            <div>
              <div className="font-display text-lg font-semibold">
                Ask Minchu <span className="font-kn text-sm font-normal text-faint">ಮಿಂಚುವನ್ನು ಕೇಳಿ</span>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-muted">Ask a lightning-safety question in Kannada, Hindi, Telugu or English and hear the answer. Free, and it works from the built-in safety guide even when the AI is off.</p>
            </div>
          </Link>
          <Link href="/data" className="group flex gap-4 rounded-2xl border border-line bg-panel p-6 hover:border-bolt/60">
            <Database className="size-6 shrink-0 text-bolt" />
            <div>
              <div className="font-display text-lg font-semibold">Open storm data</div>
              <p className="mt-1 text-sm leading-relaxed text-muted">A free dataset of hourly thunderstorm indicators for 20 taluks of Raichur, Yadgir and Koppal, with the charts and the limits explained.</p>
            </div>
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-24 md:px-8">
        <div className="relative overflow-hidden rounded-[28px] border border-bolt/30 bg-linear-to-br from-[#1b1806] via-panel to-panel p-10 md:p-14">
          <Zap className="absolute -right-6 -top-6 size-56 text-bolt/10" fill="currentColor" strokeWidth={0} />
          <h2 className="max-w-2xl font-display text-4xl font-bold tracking-tight md:text-5xl">Watch the sky over Raichur, Yadgir and Koppal, live.</h2>
          <p className="mt-3 max-w-xl text-muted">The command centre shows real weather data, the storm cells being tracked and every alert as it happens. Register to be warned before lightning arrives.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/dashboard" className="inline-flex h-12 items-center gap-2 rounded-xl bg-bolt px-5 font-semibold text-bolt-ink hover:bg-[#ffe073]">
              Open command centre <ArrowRight className="size-4" />
            </Link>
            <Link href="/join" className="inline-flex h-12 items-center gap-2 rounded-xl border border-line-2 px-5 font-semibold hover:bg-panel-2">
              Register for alerts
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-xs text-faint md:px-8">
          <Logo />
          <nav className="flex gap-4 text-sm text-muted">
            <Link href="/alerts" className="hover:text-text">Browser alerts</Link>
            <Link href="/clock" className="hover:text-text">Safety clock</Link>
            <Link href="/ask" className="hover:text-text">Ask Minchu</Link>
            <Link href="/data" className="hover:text-text">Open data</Link>
            <Link href="/judges" className="hover:text-text">For judges</Link>
            <Link href="/join" className="hover:text-text">Join</Link>
          </nav>
          <p>Data: NCRB ADSI 2023 · village and shelter data © OpenStreetMap contributors (ODbL) · weather by Open-Meteo and MET Norway. Rehearsals are always labelled DRILL.</p>
        </div>
      </footer>
    </div>
  );
}
