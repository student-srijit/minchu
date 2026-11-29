"use client";

import { useSyncExternalStore } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, MessageCircle, Phone, Send, Smartphone } from "lucide-react";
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
              <li>Get a text and a voice note before lightning arrives, with “I&apos;m safe” and “Need help” buttons</li>
            </ol>
          </div>
        ) : (
          <div className="space-y-3 text-sm text-muted">
            <p>The free Telegram channel switches on when the operator adds a bot token (<code className="rounded bg-panel-3 px-1 font-mono text-xs">TELEGRAM_BOT_TOKEN</code>). Until then, register with the Android app below.</p>
            <Pill tone="warn">Telegram not configured</Pill>
          </div>
        )}
      </Panel>

      <Panel kicker="Any phone" title={<span className="inline-flex items-center gap-1.5"><Phone className="size-4 text-bolt" /> Voice call + keypad</span>}>
        <div className="space-y-3 text-sm text-muted">
          <p>Keypad phones need nothing installed. A village volunteer registers the number once. When lightning approaches, the phone rings with a Kannada warning naming the nearest shelter, and one keypress confirms they are safe.</p>
          <ul className="space-y-1.5">
            <li className="flex gap-2"><b className="w-6 text-text">1</b> I&apos;m safe</li>
            <li className="flex gap-2"><b className="w-6 text-text">2</b> I need help → volunteer is sent</li>
            <li className="flex gap-2"><b className="w-6 text-text">9</b> Repeat the message</li>
          </ul>
          <p>An SMS reply of <b className="text-text">1</b> or <b className="text-text">2</b> works too.</p>
          {config && !config.integrations.twilio_voice?.enabled && <Pill tone="warn">{config.demo_data ? "Twilio not configured · calls ring the phone simulator" : "Voice calls are not switched on yet (Twilio not configured)"}</Pill>}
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
          <div className="flex items-center gap-1.5 text-[11px] text-faint">
            <MessageCircle className="size-3" /> WhatsApp works through the Twilio sandbox when configured
          </div>
          <p className="text-center text-xs text-faint">Each person gets a personal sign-in code when they register; it is what lets the app act as that person. The list of registered people is private to the operator.</p>
        </div>
      </Panel>

      {config?.demo_data && phoneUrl && (
        <Panel kicker="Development demo" title={<span className="inline-flex items-center gap-1.5"><Smartphone className="size-4 text-bolt" /> Phone simulator</span>}>
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-white p-4">
              <QRCodeSVG value={phoneUrl} size={200} level="M" />
            </div>
            <p className="text-center text-sm text-muted">Scan to turn your own phone into a simulated keypad phone for the seeded demo person. Only available where demo data was seeded.</p>
          </div>
        </Panel>
      )}
    </div>
  );
}
