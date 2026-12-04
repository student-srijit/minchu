import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import PeoplePage from "@/components/pages/PeoplePage";

export const metadata: Metadata = { title: "People · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Registration" title="Who gets the alerts">
        Village volunteers (Minchu Mitras) register farmers, labourers and shepherds. People join through the Telegram bot or the Minchu app; people without a smartphone are covered by the village siren and by volunteers who check on them. Everyone here registered themselves or was registered by a volunteer; each person has a personal sign-in code, and this list is visible to the operator only.
      </PageHeader>
      <PeoplePage />
    </AppShell>
  );
}
