import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import HouseholdPage from "@/components/pages/HouseholdPage";

export const metadata: Metadata = { title: "My household · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Everyone counts · ಎಲ್ಲರೂ ಮುಖ್ಯ" title="My household">
        Add children, older relatives and anyone without a phone. During a lightning alert you tell Minchu who is safe, one person at a time, so nobody is missed.
      </PageHeader>
      <HouseholdPage />
    </AppShell>
  );
}
