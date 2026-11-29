import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import SettingsPage from "@/components/pages/SettingsPage";

export const metadata: Metadata = { title: "Integrations · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Free services, wired in" title="Integrations">
        Every external service is optional. Every service is optional: with no keys Minchu still tracks real weather and shows alerts on the dashboard, and each key you add switches on one more way of reaching people.
      </PageHeader>
      <SettingsPage />
    </AppShell>
  );
}
