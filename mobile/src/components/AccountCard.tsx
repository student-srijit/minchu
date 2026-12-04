import { Pressable, Text, View } from "react-native";
import { Btn, Card, Chip, Row, T } from "@/components/ui";
import type { Profile } from "@/lib/accounts";
import { C } from "@/lib/theme";

/** The round letter badge used for an account. */
export function Avatar({ profile, size = 44 }: { profile: Pick<Profile, "name" | "mode">; size?: number }) {
  const color = profile.mode === "mitra" ? C.bolt : C.good;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color + "26", borderWidth: 1.5, borderColor: color, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color, fontWeight: "800", fontSize: Math.round(size * 0.42) }}>{(profile.name || "?").trim().slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

export const roleLabel = (mode: Profile["mode"]) => (mode === "mitra" ? "Minchu Mitra · ಮಿಂಚು ಮಿತ್ರ" : "Farmer · ರೈತ");

/**
 * One remembered account as a big tappable card: "Continue as Basamma · Farmer · Jawalagera".
 * An account whose code the server refused shows what is wrong and how to fix it.
 */
export default function AccountCard({
  profile,
  active,
  onPress,
  onEnterCode,
  onRemove,
}: {
  profile: Profile;
  active?: boolean;
  onPress?: () => void;
  onEnterCode?: () => void;
  onRemove?: () => void;
}) {
  const usable = !profile.needsCode;
  return (
    <Card style={[{ gap: 10 }, active && { borderColor: C.bolt, backgroundColor: "#16180f" }, !usable && { borderColor: C.danger }]}>
      <Pressable onPress={usable ? onPress : undefined} disabled={!usable || !onPress} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 14 }, pressed && { opacity: 0.8 }]}>
        <Avatar profile={profile} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <T weight="800" size={17} numberOfLines={1}>
            {active ? profile.name : `Continue as ${profile.name}`}
          </T>
          <T size={12.5} color={C.muted} numberOfLines={1}>
            {roleLabel(profile.mode)}
          </T>
          {profile.villageName ? (
            <T size={12.5} color={C.faint} numberOfLines={1}>
              {profile.villageName}
            </T>
          ) : null}
        </View>
        {active ? <Chip label="Using now" tone="good" /> : null}
        {!usable ? <Chip label="Needs a new code" tone="bad" /> : null}
      </Pressable>
      {!usable ? (
        <>
          <T size={12.5} color={C.muted}>
            The code for this account no longer works (it was replaced, or the account was removed). Enter the new code, or remove the account from this phone.
          </T>
          <Row>
            {onEnterCode ? <Btn size="sm" variant="primary" title="Enter new code" onPress={onEnterCode} /> : null}
            {onRemove ? <Btn size="sm" variant="ghost" title="Remove" onPress={onRemove} /> : null}
          </Row>
        </>
      ) : onRemove ? (
        <Row style={{ justifyContent: "flex-end" }}>
          <Btn size="sm" variant="ghost" title="Remove from this phone" onPress={onRemove} />
        </Row>
      ) : null}
    </Card>
  );
}
