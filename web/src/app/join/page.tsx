import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import JoinPage from "@/components/pages/JoinPage";

export const metadata: Metadata = { title: "Join · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="ನೋಂದಣಿ · Sign up" title="Get lightning alerts for your village">
        Three ways in, from a ₹1,000 keypad phone to a smartphone. All are free for the villager.
      </PageHeader>
      <JoinPage />
    </AppShell>
  );
}
