import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import PhoneGate from "@/components/phone/PhoneGate";

export const metadata: Metadata = { title: "Phone simulator · Minchu" };

export default function PhonePage() {
  return (
    <AppShell>
      <PageHeader kicker="Development tool" title="Phone simulator">
        A keypad phone needs no app and no reading: it rings, speaks the warning in Kannada, and one keypress tells the taluk office the person is safe. This simulator shows that call for seeded demo people.
      </PageHeader>
      <PhoneGate />
    </AppShell>
  );
}
