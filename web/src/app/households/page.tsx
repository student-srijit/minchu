import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import HouseholdsConsole from "@/components/pages/HouseholdsConsole";

export const metadata: Metadata = { title: "Village households · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Volunteers and the Boss" title="Village households">
        Every household in the village with every individual&apos;s own status, and how it is known: said by themselves, reported by the family, or checked by a volunteer.
      </PageHeader>
      <HouseholdsConsole />
    </AppShell>
  );
}
