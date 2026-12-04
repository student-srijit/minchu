import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import AskPage from "@/components/pages/AskPage";

export const metadata: Metadata = { title: "Ask Minchu · Minchu" };

export default function Page() {
  return (
    <AppShell>
      <PageHeader kicker="Lightning safety · ಮಿಂಚುವನ್ನು ಕೇಳಿ" title="Ask Minchu">
        Ask what to do before, during or after a thunderstorm, in Kannada, Hindi, Telugu or English. Free. If the AI is off, answers come from the built-in safety guide.
      </PageHeader>
      <AskPage />
    </AppShell>
  );
}
