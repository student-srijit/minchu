import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import ClockPage from "@/components/pages/ClockPage";

export const metadata: Metadata = { title: "Field safety clock · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Daily lightning safety · ಹೊಲದ ಸುರಕ್ಷತಾ ಗಡಿಯಾರ" title="Field safety clock">
        Pick your village to see the next 24 hours of lightning risk and when to be out of the field. Free, and it works on a phone.
      </PageHeader>
      <ClockPage />
    </AppShell>
  );
}
