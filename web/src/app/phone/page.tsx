import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import PhoneSim from "@/components/phone/PhoneSim";

export const metadata: Metadata = { title: "Phone simulator · Minchu" };

export default function PhonePage() {
  return (
    <AppShell>
      <PageHeader kicker="Any phone, no app" title="The call Basamma gets">
        A ₹1,200 keypad phone needs no app and no reading. It rings, speaks the warning in Kannada, and one keypress tells the taluk office she is safe.
      </PageHeader>
      <PhoneSim />
    </AppShell>
  );
}
