import { router } from "expo-router";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import AccountChip from "@/components/AccountChip";
import FamilyCard from "@/components/FamilyCard";
import HelpShareBar from "@/components/HelpShareBar";
import VolunteerCall from "@/components/VolunteerCall";
import { startForOpenRequest } from "@/lib/helpshare";
import Icon from "@/components/Icon";
import LevelCard from "@/components/LevelCard";
import SafetyClock from "@/components/SafetyClock";
import SawLightning from "@/components/SawLightning";
import SceneBanner from "@/components/SceneBanner";
import { Btn, Card, Kicker, Row, Screen, T } from "@/components/ui";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

/** Farmer mode: one big, voice-first screen. Large text, Kannada first, two giant answers. */
export default function Farmer() {
  const { live, village, lastAlert, respond, replay, syncPending, settings } = useApp();
  const level = live.level;
  const urgent = level === "warning" || level === "danger";

  useEffect(() => {
    if (urgent) syncPending();
  }, [urgent, syncPending]);

  const pending = lastAlert && lastAlert.kind === "alert" && lastAlert.deliveryId && urgent ? lastAlert : null;

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Row>
          <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: C.bolt, alignItems: "center", justifyContent: "center" }}>
            <Icon name="zap" size={18} color={C.boltInk} fill={C.boltInk} stroke={1} />
          </View>
          <View>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: "800" }}>ಮಿಂಚು · Minchu</Text>
            <Row gap={6}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: live.connected ? C.good : C.danger }} />
              <Text style={{ color: C.faint, fontSize: 11.5 }}>
                {live.connected ? "ಸಂಪರ್ಕದಲ್ಲಿದೆ · connected" : "ಸಂಪರ್ಕ ಇಲ್ಲ · offline"} · {settings.personName}
              </Text>
            </Row>
          </View>
        </Row>
        <Row gap={4}>
          <AccountChip />
        <Pressable onPress={() => router.push("/settings")} hitSlop={12} style={{ padding: 6 }}>
          <Icon name="sliders" color={C.muted} />
        </Pressable>
        </Row>
      </Row>

      <SceneBanner level={level} stale={live.stale} />
      <LevelCard level={level} eta={live.eta} village={village?.name} villageKn={village?.name_kn} large stale={live.stale} />

      {pending && !pending.responded ? (
        <View style={{ gap: 12 }}>
          <Btn size="xl" variant="good" title="ನಾನು ಸುರಕ್ಷಿತ" sub="I'm safe · 1" icon={<Icon name="check" size={32} color="#fff" stroke={3} />} onPress={() => respond("1")} />
          <Btn size="xl" variant="help" title="ಸಹಾಯ ಬೇಕು" sub="I need help · 2" icon={<Icon name="help" size={30} color="#fff" />} onPress={async () => (await respond("2"), void startForOpenRequest())} />
        </View>
      ) : null}

      {pending?.responded ? (
        <Card style={{ borderColor: pending.responded === "safe" ? C.good : C.s2, gap: 6 }}>
          <T kn weight="700" size={18} color={pending.responded === "safe" ? "#7ff08f" : "#ffb08a"}>
            {pending.responded === "safe" ? "✓ ನೀವು ಸುರಕ್ಷಿತ ಎಂದು ದಾಖಲಾಗಿದೆ" : "🆘 ಸಹಾಯ ಬರುತ್ತಿದೆ"}
          </T>
          {pending.reply ? (
            <T kn size={15} color={C.muted}>
              {pending.reply}
            </T>
          ) : null}
        </Card>
      ) : null}

      <HelpShareBar />
      <FamilyCard />
      <VolunteerCall />

      <SafetyClock />

      <SawLightning />
      <Btn variant="solid" size="lg" title="Ask Minchu · ಮಿಂಚುವನ್ನು ಕೇಳಿ" sub="Speak or type your question" icon={<Icon name="mic" size={20} color={C.bolt} />} onPress={() => router.push("/ask")} />

      {lastAlert ? (
        <Card style={{ gap: 10 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Kicker>Last message · ಕೊನೆಯ ಸಂದೇಶ</Kicker>
            <Pressable onPress={replay} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="volume" size={18} color={C.bolt} />
              <Text style={{ color: C.bolt, fontWeight: "700" }}>ಕೇಳಿ · Listen</Text>
            </Pressable>
          </Row>
          <T kn size={17} style={{ lineHeight: 28 }}>
            {lastAlert.text}
          </T>
        </Card>
      ) : null}

      {village ? (
        <Card style={{ gap: 8 }}>
          <Kicker>Where to go · ಎಲ್ಲಿಗೆ ಹೋಗಬೇಕು</Kicker>
          <Row style={{ alignItems: "flex-start" }}>
            <Icon name="building" color={C.good} size={26} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T kn size={18} weight="700" style={{ lineHeight: 28 }}>
                {village.shelter_text?.kn}
              </T>
              <T size={13} color={C.faint}>
                {village.shelter_text?.en}
              </T>
            </View>
          </Row>
        </Card>
      ) : null}

      <Card style={{ gap: 8 }}>
        <Kicker>When lightning comes · ಮಿಂಚು ಬಂದಾಗ</Kicker>
        {[
          ["ಪಕ್ಕಾ ಕಟ್ಟಡದ ಒಳಗೆ ಹೋಗಿ", "Go inside a pucca building"],
          ["ಮರದ ಕೆಳಗೆ ನಿಲ್ಲಬೇಡಿ", "Never shelter under a tree"],
          ["ನೀರು, ವಿದ್ಯುತ್ ಕಂಬ, ಲೋಹದಿಂದ ದೂರವಿರಿ", "Keep away from water, poles and metal"],
          ["ಕಟ್ಟಡ ಇಲ್ಲದಿದ್ದರೆ ಕಾಲು ಜೋಡಿಸಿ ಕುಕ್ಕರಗಾಲಿನಲ್ಲಿ ಕುಳಿತುಕೊಳ್ಳಿ", "No building? Crouch low, feet together"],
          ["ಕೊನೆಯ ಗುಡುಗಿನ ನಂತರ 30 ನಿಮಿಷ ಕಾಯಿರಿ", "Wait 30 minutes after the last thunder"],
        ].map(([kn, en]) => (
          <Row key={en} style={{ alignItems: "flex-start" }}>
            <Text style={{ color: C.bolt, fontSize: 16, lineHeight: 24 }}>•</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T kn size={15} weight="600">
                {kn}
              </T>
              <T size={12} color={C.faint}>
                {en}
              </T>
            </View>
          </Row>
        ))}
      </Card>

      <Btn variant="ghost" title="Full safety guide · ಸುರಕ್ಷತೆ ಮಾರ್ಗದರ್ಶಿ" icon={<Icon name="shield" size={16} color={C.good} />} onPress={() => router.push("/guide")} />
    </Screen>
  );
}
