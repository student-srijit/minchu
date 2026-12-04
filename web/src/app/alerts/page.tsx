import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import AlertsPage from "@/components/pages/AlertsPage";

export const metadata: Metadata = { title: "Browser alerts · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Free · no app needed · ಬ್ರೌಸರ್ ಎಚ್ಚರಿಕೆ" title="Get alerts on this phone">
        Register once and this phone shows a lightning alert, with I&apos;m safe and Need help buttons, even when the website is closed. Free, and nothing to install on Android Chrome.
      </PageHeader>
      <AlertsPage />
    </AppShell>
  );
}
