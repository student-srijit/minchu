import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import AnalyticsPage from "@/components/pages/AnalyticsPage";

export const metadata: Metadata = { title: "Analytics · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Accountability" title="Did the warning reach people?">
        Most warning systems count alerts sent. Minchu counts people who confirmed they are safe, and shows who has not.
      </PageHeader>
      <AnalyticsPage />
    </AppShell>
  );
}
