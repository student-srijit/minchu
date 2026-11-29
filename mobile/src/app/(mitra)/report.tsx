import * as Location from "expo-location";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Icon, { type IconName } from "@/components/Icon";
import TopBar from "@/components/TopBar";
import { Btn, Card, Field, Kicker, Row, Screen, T } from "@/components/ui";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { C, R } from "@/lib/theme";

const KINDS: { key: string; label: string; kn: string; icon: IconName; color: string }[] = [
  { key: "strike", label: "Lightning strike", kn: "ಸಿಡಿಲು ಬಿತ್ತು", icon: "zap", color: C.bolt },
  { key: "injury", label: "Someone injured", kn: "ಗಾಯ", icon: "help", color: C.danger },
  { key: "damage", label: "Damage", kn: "ಹಾನಿ", icon: "building", color: C.warn },
  { key: "shelter_full", label: "Shelter full", kn: "ಆಶ್ರಯ ತುಂಬಿದೆ", icon: "users", color: C.watch },
  { key: "other", label: "Other", kn: "ಇತರೆ", icon: "flag", color: C.muted },
];

export default function Report() {
  const { settings } = useApp();
  const [kind, setKind] = useState("strike");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setMsg(null);
    let lat: number | null = null;
    let lon: number | null = null;
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.granted) {
        const pos = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        lat = pos?.coords.latitude ?? null;
        lon = pos?.coords.longitude ?? null;
      }
    } catch {
      /* location optional */
    }
    try {
      await api.post("/api/reports", { kind, note: note.trim(), person_id: settings.personId, village_id: settings.villageId, lat, lon });
      setMsg({ ok: true, text: `✓ Sent to the taluk command centre${lat ? " with your location" : ""}.` });
      setNote("");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <TopBar title="Field report" kn="ವರದಿ" />
      <T size={13} color={C.muted}>
        Tell the taluk office what you see. Injuries are flagged as critical on the command centre immediately.
      </T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {KINDS.map((k) => (
          <Pressable key={k.key} onPress={() => setKind(k.key)} style={{ width: "48%", flexGrow: 1 }}>
            <View style={{ borderRadius: R.lg, borderWidth: 1.5, borderColor: kind === k.key ? k.color : C.line, backgroundColor: kind === k.key ? C.panel2 : C.panel, padding: 14, gap: 8, minHeight: 96 }}>
              <Icon name={k.icon} color={k.color} size={24} />
              <T weight="700">{k.label}</T>
              <T kn size={13} color={C.muted}>
                {k.kn}
              </T>
            </View>
          </Pressable>
        ))}
      </View>
      <Card style={{ gap: 10 }}>
        <Kicker>Details (optional)</Kicker>
        <Field value={note} onChangeText={setNote} placeholder="e.g. Tree hit near the temple, 2 goats killed" multiline style={{ height: 96, textAlignVertical: "top", paddingTop: 12 }} />
        <Row>
          <Icon name="pin" size={16} color={C.faint} />
          <T size={12} color={C.faint} style={{ flex: 1, minWidth: 0 }}>
            Your GPS location is attached if you allow it.
          </T>
        </Row>
      </Card>
      {msg ? (
        <T size={13} color={msg.ok ? "#7ff08f" : "#ff8a8b"}>
          {msg.text}
        </T>
      ) : null}
      <Btn variant="primary" size="lg" title="Send report · ಕಳುಹಿಸಿ" loading={busy} onPress={send} />
    </Screen>
  );
}
