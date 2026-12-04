import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";
import AccountChip from "./AccountChip";
import Icon from "./Icon";

export default function TopBar({ title, kn }: { title: string; kn?: string }) {
  const { live, settings } = useApp();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: C.bolt, alignItems: "center", justifyContent: "center" }}>
        <Icon name="zap" size={18} color={C.boltInk} fill={C.boltInk} stroke={1} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: C.text, fontSize: 18, fontWeight: "800" }}>
          {title} {kn ? <Text style={{ color: C.muted, fontSize: 14, fontWeight: "600" }}>{kn}</Text> : null}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: live.connected ? C.good : C.danger }} />
          <Text style={{ color: C.faint, fontSize: 11.5 }} numberOfLines={1}>
            {live.connected ? `${live.simMode === "live" ? "LIVE" : "Simulation"}${live.scenario ? " · " + live.scenario : ""}` : "Offline - reconnecting"} · {settings.personName}
          </Text>
        </View>
      </View>
      <AccountChip />
      <Pressable onPress={() => router.push("/settings")} hitSlop={10} style={{ padding: 6 }}>
        <Icon name="sliders" color={C.muted} />
      </Pressable>
    </View>
  );
}
