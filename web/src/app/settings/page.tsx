import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import SettingsPage from "@/components/pages/SettingsPage";

export const metadata: Metadata = { title: "Integrations · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Free services, wired in" title="Integrations">
        Every external service is optional. With no keys at all Minchu runs end to end on simulation, and each key you add switches one channel to real.
      </PageHeader>
      <SettingsPage />
    </AppShell>
  );
}
