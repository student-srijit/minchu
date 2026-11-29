import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import PeoplePage from "@/components/pages/PeoplePage";

export const metadata: Metadata = { title: "People · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Registration" title="Who gets the call">
        Village volunteers (Minchu Mitras) register farmers, labourers and shepherds. A keypad phone number is all that&apos;s needed. Everyone here registered themselves or was registered by a volunteer; each person has a personal sign-in code, and this list is visible to the operator only.
      </PageHeader>
      <PeoplePage />
    </AppShell>
  );
}
