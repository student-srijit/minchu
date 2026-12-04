"use client";

import Link from "next/link";
import { AlarmClock, BellRing, ClipboardCheck, Download, MessageCircleQuestion, Satellite, Send, UserPlus } from "lucide-react";
import { useConfig } from "@/lib/config";

export const APK_URL = "https://github.com/student-srijit/minchu/releases/latest/download/MinchuMitra.apk";

/** Calls to action that follow what the engine actually has switched on. */
export default function HeroActions() {
  const config = useConfig();
  const bot = config?.telegram_bot;
  return (
    <div className="mt-8 flex flex-wrap gap-3">
      <Link href="/dashboard" className="inline-flex h-12 items-center gap-2 rounded-xl bg-bolt px-5 font-semibold text-bolt-ink shadow-[0_10px_40px_rgba(255,210,63,0.25)] hover:bg-[#ffe073]">
        <Satellite className="size-4" /> Open live command centre
      </Link>
      {bot ? (
        <a href={`https://t.me/${bot}?start=join`} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center gap-2 rounded-xl border border-line-2 px-5 font-semibold hover:bg-panel-2">
          <Send className="size-4 text-[#5fb3ff]" /> Get alerts on Telegram
        </a>
      ) : (
        <Link href="/join" className="inline-flex h-12 items-center gap-2 rounded-xl border border-line-2 px-5 font-semibold hover:bg-panel-2">
          <UserPlus className="size-4" /> Register for alerts
        </Link>
      )}
      <a href={APK_URL} className="inline-flex h-12 items-center gap-2 rounded-xl border border-line-2 px-5 font-semibold hover:bg-panel-2">
        <Download className="size-4" /> Download the Android app
      </a>
      <div className="flex w-full flex-wrap gap-x-5 gap-y-2 text-sm">
        <Link href="/alerts" className="inline-flex items-center gap-1.5 font-semibold text-bolt hover:underline">
          <BellRing className="size-4" /> Get alerts in your browser, no app
        </Link>
        <Link href="/clock" className="inline-flex items-center gap-1.5 text-muted hover:text-text">
          <AlarmClock className="size-4" /> Field safety clock
        </Link>
        <Link href="/ask" className="inline-flex items-center gap-1.5 text-muted hover:text-text">
          <MessageCircleQuestion className="size-4" /> Ask Minchu
        </Link>
        <Link href="/judges" className="inline-flex items-center gap-1.5 text-muted hover:text-text">
          <ClipboardCheck className="size-4" /> For judges: 3-minute tour
        </Link>
      </div>
    </div>
  );
}
