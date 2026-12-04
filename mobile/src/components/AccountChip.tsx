import { router } from "expo-router";
import { Pressable, Text } from "react-native";
import { Avatar } from "@/components/AccountCard";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

/** A small "who is this phone signed in as" badge for the screen headers. Tap it to switch account. */
export default function AccountChip() {
  const { settings, accounts } = useApp();
  if (!settings.personId) return null;
  const me = accounts.find((a) => a.personId === settings.personId);
  if (!me) return null;
  return (
    <Pressable
      onPress={() => router.push("/accounts")}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Signed in as ${me.name}. Switch account`}
      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 3, paddingLeft: 3, paddingRight: 9, borderRadius: 999, borderWidth: 1, borderColor: C.line2, backgroundColor: C.panel }, pressed && { opacity: 0.7 }]}
    >
      <Avatar profile={me} size={26} />
      <Text numberOfLines={1} style={{ color: C.muted, fontSize: 12, fontWeight: "700", maxWidth: 72 }}>
        {me.name}
      </Text>
    </Pressable>
  );
}
