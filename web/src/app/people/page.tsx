import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import PeoplePage from "@/components/pages/PeoplePage";

export const metadata: Metadata = { title: "People · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Registration" title="Who gets the call">
        Village volunteers (Minchu Mitras) register farmers, labourers and shepherds. A keypad phone number is all that&apos;s needed. Simulated villagers fill the pilot region for drills and are never actually dialled.
      </PageHeader>
      <PeoplePage />
    </AppShell>
  );
}
