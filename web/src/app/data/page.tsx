import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import DataPage from "@/components/pages/DataPage";

export const metadata: Metadata = { title: "Open storm data · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Open data" title="Storm history for Raichur, Yadgir and Koppal">
        Hourly thunderstorm indicators for 20 taluks, free to download. It shows when thunderstorms are likely in this region and tests Minchu&apos;s warning logic. It is model data, not a record of lightning strikes.
      </PageHeader>
      <DataPage />
    </AppShell>
  );
}
