import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import JoinPage from "@/components/pages/JoinPage";

export const metadata: Metadata = { title: "Join · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="ನೋಂದಣಿ · Sign up" title="Get lightning alerts for your village">
        Three ways to be protected: Telegram, the Minchu app, or the village siren and a volunteer who checks on you. All are free for the villager.
      </PageHeader>
      <JoinPage />
    </AppShell>
  );
}
