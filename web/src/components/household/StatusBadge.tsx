import { CheckCircle2, CircleHelp, ShieldCheck, TriangleAlert } from "lucide-react";
import { Pill } from "@/components/ui";
import { STATUS_UI, type StatusLabel } from "@/lib/household";

/** A status as an icon AND words (never colour alone), with the Kannada text for villagers. */
export default function StatusBadge({ label, kn = false }: { label: StatusLabel; kn?: boolean }) {
  const s = STATUS_UI[label];
  const Icon = label === "UNCONFIRMED" ? CircleHelp : label.includes("NEED") || label.includes("NEEDS") ? TriangleAlert : label.startsWith("VOLUNTEER") ? ShieldCheck : CheckCircle2;
  return (
    <Pill tone={s.tone} className="gap-1">
      <Icon className="size-3.5" aria-hidden />
      <span>{s.text}</span>
      {kn && <span className="opacity-80">· {s.kn}</span>}
    </Pill>
  );
}
