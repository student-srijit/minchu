"use client";

import Link from "next/link";
import { Phone } from "lucide-react";
import { useConfig } from "@/lib/config";
import { Empty } from "@/components/ui";
import PhoneSim from "./PhoneSim";

/** The simulator stands in for a villager's phone using seeded demo people, so it only exists where those do. */
export default function PhoneGate() {
  const config = useConfig();
  if (!config) return <div className="h-64 animate-pulse rounded-2xl bg-panel" />;
  if (!config.demo_data) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-line bg-panel p-6">
        <Empty icon={<Phone className="size-6" />} title="The phone simulator is a development tool">
          It plays the part of a villager&apos;s phone using seeded demo people. This is a live deployment, so there are none and nothing here is simulated. Real people are reached by voice calls, SMS, Telegram and the Android app.
        </Empty>
        <div className="mt-2 flex justify-center gap-4 text-sm">
          <Link href="/join" className="font-semibold text-bolt hover:underline">Register for alerts</Link>
          <Link href="/dashboard" className="font-semibold text-muted hover:text-text">Open the command centre</Link>
        </div>
      </div>
    );
  }
  return <PhoneSim />;
}
