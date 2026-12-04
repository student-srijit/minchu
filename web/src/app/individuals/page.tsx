import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import IndividualsPage from "@/components/pages/IndividualsPage";

export const metadata: Metadata = { title: "People safety · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="The Boss" title="Every person, counted once">
        Account holders and their dependants, with safety by district, taluk, village and household. Family reports and volunteer checks are kept apart.
      </PageHeader>
      <IndividualsPage />
    </AppShell>
  );
}
