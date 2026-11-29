import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import VillagesPage from "@/components/pages/VillagesPage";

export const metadata: Metadata = { title: "Villages · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Raichur · Yadgir · Koppal" title="Every village, every shelter">
        Real villages and pucca shelters from OpenStreetMap, each with its taluk, population estimate and nearest safe building, so every alert can say exactly where to go.
      </PageHeader>
      <VillagesPage />
    </AppShell>
  );
}
