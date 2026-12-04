import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import PhoneGate from "@/components/phone/PhoneGate";

export const metadata: Metadata = { title: "Phone simulator (dev) · Minchu" };

export default function PhonePage() {
  return (
    <AppShell>
      <PageHeader kicker="Development tool" title="Phone simulator">
        Development only. Real people are alerted on Telegram and in the Minchu app; this simulator plays a villager&apos;s phone for the seeded demo people so the whole alert flow can be rehearsed on one laptop.
      </PageHeader>
      <PhoneGate />
    </AppShell>
  );
}
