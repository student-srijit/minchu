import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import ReportsPage from "@/components/pages/ReportsPage";

export const metadata: Metadata = { title: "Storm reports · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="After the storm" title="Post-storm reports">
        Written automatically after the final all-clear: reach, response, the villages that still need a visit, and follow-ups for the district disaster office.
      </PageHeader>
      <ReportsPage />
    </AppShell>
  );
}
