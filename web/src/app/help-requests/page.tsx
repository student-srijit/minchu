import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import HelpInbox from "@/components/pages/HelpInbox";

export const metadata: Metadata = { title: "Help requests · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Volunteers and the Boss" title="Help requests">
        Everyone in the village who pressed I need help, with their live location while they share it. Tap Call and your phone&apos;s dialer opens with their number.
      </PageHeader>
      <HelpInbox />
    </AppShell>
  );
}
