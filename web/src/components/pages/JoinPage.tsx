"use client";

import { useSyncExternalStore } from "react";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { BellRing, Download, RadioTower, Send, Smartphone } from "lucide-react";
import { useConfig } from "@/components/dashboard/Controls";
import { APK_URL } from "@/components/landing/HeroActions";
import { Panel, Pill } from "@/components/ui";

export default function JoinPage() {
  const config = useConfig();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const bot = config?.telegram_bot;
  const tgUrl = bot ? `https://t.me/${bot}?start=join` : null;
  const phoneUrl = origin && config?.demo_person_id ? `${origin}/phone?person=${config.demo_person_id}` : "";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Panel kicker="Smartphone · free" title={<span className="inline-flex items-center gap-1.5"><Send className="size-4 text-[#5fb3ff]" /> Telegram alerts</span>}>
        {tgUrl ? (
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-white p-4">
              <QRCodeSVG value={tgUrl} size={200} level="M" />
            </div>
            <a href={tgUrl} target="_blank" className="font-mono text-sm text-bolt underline underline-offset-4">
              t.me/{bot}
            </a>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Scan, then press Start</li>
              <li>Pick a language: ಕನ್ನಡ / हिंदी / తెలుగు / English</li>
              <li>Type your village name and pick it from the list</li>
              <li>Get a message and a Kannada voice note before lightning arrives, with “I&apos;m safe” and “Need help” buttons</li>
            </ol>
          </div>
        ) : (
          <div className="space-y-3 text-sm text-muted">
            <p>The free Telegram channel switches on when the operator adds a bot token (<code className="rounded bg-panel-3 px-1 font-mono text-xs">TELEGRAM_BOT_TOKEN</code>). Until then, register with the Android app below.</p>
            <Pill tone="warn">Telegram not configured</Pill>
          </div>
        )}
      </Panel>

      <Panel kicker="Any Android phone · free" title={<span className="inline-flex items-center gap-1.5"><BellRing className="size-4 text-bolt" /> Browser alerts, no app</span>}>
        <div className="space-y-3 text-sm text-muted">
          <p>Register on this website and allow notifications. Your phone then shows a lightning alert with I&apos;m safe and Need help buttons, even when the page is closed. Nothing to install on Android Chrome (iPhone: add the site to the Home Screen first).</p>
          <Link href="/alerts" className="inline-flex h-11 items-center gap-2 rounded-xl bg-bolt px-5 font-semibold text-bolt-ink hover:bg-[#ffe073]">
            <BellRing className="size-4" /> Get alerts on this phone
          </Link>
          <p className="text-xs text-faint">The phone must be online to receive an alert. Practice alerts are marked DRILL.</p>
        </div>
      </Panel>

      <Panel kicker="No smartphone? Still covered" title={<span className="inline-flex items-center gap-1.5"><RadioTower className="size-4 text-bolt" /> Siren + volunteer</span>}>
        <div className="space-y-3 text-sm text-muted">
          <p>Minchu no longer places phone calls or sends SMS: there is no free way to do that, and every message here is free for the people who receive it. People without a smartphone are protected in two other ways.</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li><b className="text-text">Village siren beacon.</b> A low-cost siren and light that turns amber, then red, and sounds when lightning is close. <Link href="/beacon" className="font-semibold text-bolt underline underline-offset-4">See the beacons</Link></li>
            <li><b className="text-text">Volunteer check-on.</b> The village volunteer gets a list of neighbours who have not answered, and visits them.</li>
          </ul>
          <p>A family member with a smartphone can register for the household on Telegram or in the app.</p>
        </div>
      </Panel>

      <Panel kicker="Android · works offline" title={<span className="inline-flex items-center gap-1.5"><Smartphone className="size-4 text-bolt" /> Minchu Mitra app</span>}>
        <div className="flex flex-col items-center gap-4">
          <div className="rounded-2xl bg-white p-4">
            <QRCodeSVG value={APK_URL} size={200} level="M" />
          </div>
          <a href={APK_URL} className="inline-flex items-center gap-1.5 text-sm font-semibold text-bolt underline underline-offset-4">
            <Download className="size-4" /> Download MinchuMitra.apk
          </a>
          <p className="text-center text-sm text-muted">Volunteers and farmers register in the app, get alerts with an I&apos;m safe button, and it keeps working when the network drops. Android 7 or newer. Open the file and allow &ldquo;Install unknown apps&rdquo;.</p>
          <p className="text-center text-xs text-faint">Each person gets a personal sign-in code when they register; it is what lets the app act as that person. The list of registered people is private to the operator.</p>
        </div>
      </Panel>

      {config?.demo_data && phoneUrl && (
        <Panel kicker="Development demo" title={<span className="inline-flex items-center gap-1.5"><Smartphone className="size-4 text-bolt" /> Phone simulator</span>}>
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-white p-4">
              <QRCodeSVG value={phoneUrl} size={200} level="M" />
            </div>
            <p className="text-center text-sm text-muted">Development only: scan to turn your own phone into the simulated phone of a seeded demo person. Only available where demo data was seeded.</p>
          </div>
        </Panel>
      )}
    </div>
  );
}
