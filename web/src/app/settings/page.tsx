import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import SettingsPage from "@/components/pages/SettingsPage";

export const metadata: Metadata = { title: "Integrations · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Free services, wired in" title="Integrations">
        Every service here is free and optional. With no keys Minchu still tracks real weather and shows alerts on the dashboard; each key you add switches on one more feature: Telegram alerts, AI briefs and Ask Minchu, or a database that keeps registrations.
      </PageHeader>
      <SettingsPage />
    </AppShell>
  );
}
