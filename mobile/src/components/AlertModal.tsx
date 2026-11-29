import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useApp } from "@/lib/store";
import { C, LEVELS, R } from "@/lib/theme";
import Icon from "./Icon";
import { Btn } from "./ui";

/** Full-screen takeover when lightning is coming. Voice note autoplays; big 1/2 buttons answer. */
export default function AlertModal() {
  const { alert, dismissAlert, respond, replay, village } = useApp();
  if (!alert) return null;
  const meta = LEVELS[alert.level] ?? LEVELS.warning;
  const urgent = alert.level === "warning" || alert.level === "danger";
  const ink = alert.level === "clear" ? C.text : meta.ink;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={dismissAlert}>
      <SafeAreaView style={[s.root, { backgroundColor: meta.color }]} edges={["top", "bottom"]}>
        <ScrollView contentContainerStyle={{ padding: 22, gap: 16, flexGrow: 1 }}>
          <View style={s.head}>
            <View style={s.bolt}>
              <Icon name={urgent ? "zap" : alert.level === "all_clear" ? "shield" : "storm"} size={26} color={C.bolt} fill={urgent ? C.bolt : "none"} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: ink, fontSize: 13, fontWeight: "800", letterSpacing: 1.2 }}>
                {meta.icon} {meta.label.toUpperCase()} · MINCHU
              </Text>
              {village ? (
                <Text style={{ color: ink, opacity: 0.85, fontSize: 13 }}>
                  {village.name} {village.name_kn ? `· ${village.name_kn}` : ""}
                </Text>
              ) : null}
            </View>
          </View>
          <Text style={{ color: ink, fontSize: 40, fontWeight: "900", lineHeight: 60 }}>{meta.kn}</Text>
          <View style={[s.msg, { backgroundColor: "rgba(0,0,0,0.18)" }]}>
            <Text style={{ color: ink, fontSize: 19, lineHeight: 31, fontWeight: "600" }}>{alert.reply ?? alert.text}</Text>
          </View>
          {village?.shelter_text?.kn && urgent && !alert.responded ? (
            <View style={[s.msg, { backgroundColor: "rgba(255,255,255,0.14)", flexDirection: "row", gap: 10, alignItems: "center" }]}>
              <Icon name="building" color={ink} />
              <Text style={{ color: ink, fontSize: 15, flex: 1, lineHeight: 23, fontWeight: "700" }}>{village.shelter_text.kn}</Text>
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {alert.deliveryId && !alert.responded ? (
            <View style={{ gap: 12 }}>
              <Btn size="xl" variant="good" title="ನಾನು ಸುರಕ್ಷಿತ" sub="1 · I'm safe" icon={<Icon name="check" size={30} color="#fff" stroke={3} />} onPress={() => respond("1")} />
              <Btn size="xl" variant="help" title="ಸಹಾಯ ಬೇಕು" sub="2 · I need help" icon={<Icon name="help" size={28} color="#fff" />} onPress={() => respond("2")} />
            </View>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            {alert.audioUrl ? <Btn style={{ flex: 1 }} variant="solid" title="ಮತ್ತೆ ಕೇಳಿ · Replay" icon={<Icon name="volume" size={18} />} onPress={replay} /> : null}
            <Btn style={{ flex: 1 }} variant="solid" title={alert.responded || !alert.deliveryId ? "Close" : "Later"} onPress={dismissAlert} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  bolt: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#0a0e13", alignItems: "center", justifyContent: "center" },
  msg: { borderRadius: R.lg, padding: 16 },
});
