import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import JudgesPage from "@/components/pages/JudgesPage";

export const metadata: Metadata = { title: "For judges · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="For judges · ತೀರ್ಪುಗಾರರಿಗೆ" title="A 3-minute tour">
        Seven short steps, with live status from the running engine. Everything here is the real system: the numbers come from the engine, and anything that is a reconstruction or a model says so.
      </PageHeader>
      <JudgesPage />
    </AppShell>
  );
}
