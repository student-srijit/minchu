import { Text, View } from "react-native";
import { STATUS_UI, type StatusLabel } from "@/lib/household";
import { C } from "@/lib/theme";

const TONE = { good: C.good, bad: C.danger, warn: C.watch, info: C.s1 } as const;
const MARK = { good: "✓", bad: "!", warn: "?", info: "✓" } as const;

/** A status as a symbol AND words (Kannada first when asked): never colour alone. */
export default function StatusPill({ label, kn = false }: { label: StatusLabel; kn?: boolean }) {
  const u = STATUS_UI[label];
  const color = TONE[u.tone];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: color + "26", borderWidth: 1, borderColor: color + "66" }}>
      <Text style={{ color, fontWeight: "900", fontSize: 12 }}>{MARK[u.tone]}</Text>
      <Text style={{ color, fontWeight: "700", fontSize: 12 }}>{kn ? `${u.kn} · ${u.en}` : u.en}</Text>
    </View>
  );
}
