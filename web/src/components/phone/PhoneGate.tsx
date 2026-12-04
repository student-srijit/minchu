"use client";

import Link from "next/link";
import { Phone } from "lucide-react";
import { useConfig, useIsAdmin } from "@/lib/config";
import { Empty } from "@/components/ui";
import Locked from "@/components/Locked";
import PhoneSim from "./PhoneSim";

/** The simulator stands in for a villager's phone using seeded demo people, so it only exists where those do. */
export default function PhoneGate() {
  const config = useConfig();
  const admin = useIsAdmin();
  if (!config) return <div className="h-64 animate-pulse rounded-2xl bg-panel" />;
  if (!config.demo_data) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-line bg-panel p-6">
        <Empty icon={<Phone className="size-6" />} title="The phone simulator is a development tool">
          It plays the part of a villager&apos;s phone using seeded demo people. This is a live deployment, so there are none and nothing here is simulated. Real people are alerted on Telegram (with a Kannada voice note) and in the Android app, and covered by village siren beacons and volunteer check-ons.
        </Empty>
        <div className="mt-2 flex justify-center gap-4 text-sm">
          <Link href="/join" className="font-semibold text-bolt hover:underline">Register for alerts</Link>
          <Link href="/dashboard" className="font-semibold text-muted hover:text-text">Open the command centre</Link>
        </div>
      </div>
    );
  }
  if (!admin) {
    return (
      <Locked title="The phone simulator is an operator tool">
        It plays a registered person&apos;s phone, so it can only be used with the operator token.
      </Locked>
    );
  }
  return <PhoneSim />;
}
