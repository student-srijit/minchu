import { router } from "expo-router";
import { Text, useWindowDimensions, View } from "react-native";
import Icon from "@/components/Icon";
import LevelCard from "@/components/LevelCard";
import Radar from "@/components/Radar";
import SafetyClock from "@/components/SafetyClock";
import SawLightning from "@/components/SawLightning";
import SceneBanner from "@/components/SceneBanner";
import TopBar from "@/components/TopBar";
import { Btn, Card, Kicker, Row, Screen, T } from "@/components/ui";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

export default function MitraHome() {
  const { live, village } = useApp();
  const { width } = useWindowDimensions();
  const level = live.level === "clear" && live.alertedLevel === "warning" ? "warning" : live.level;
  const sevColor: Record<string, string> = { critical: C.danger, high: C.warn, medium: C.watch, low: C.watch, ok: C.good, info: C.line2 };

  return (
    <Screen>
      <TopBar title="Minchu Mitra" kn="ಮಿಂಚು ಮಿತ್ರ" />
      <SceneBanner level={level} stale={live.stale} />
      <LevelCard level={level} eta={live.eta} village={village?.name} villageKn={village?.name_kn} stale={live.stale} />

      {(level === "warning" || level === "danger") && (
        <Card style={{ borderColor: C.warn, gap: 10 }}>
          <Row>
            <Icon name="alert" color={C.warn} />
            <T weight="700" style={{ flex: 1, minWidth: 0 }}>
              Your job now · ಈಗ ನಿಮ್ಮ ಕೆಲಸ
            </T>
          </Row>
          <T kn size={14} color={C.muted}>
            ಹೊಲದಲ್ಲಿರುವವರನ್ನು ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಕಳುಹಿಸಿ. “ಸುರಕ್ಷಿತ” ಎಂದು ದೃಢಪಡಿಸದವರನ್ನು ಸಂಪರ್ಕಿಸಿ.
          </T>
          <T size={12.5} color={C.faint}>
            Send people in the fields to a pucca building, then reach everyone who has not confirmed safe.
          </T>
          <Btn variant="primary" title="Open check-on list" icon={<Icon name="users" size={18} color={C.boltInk} />} onPress={() => router.navigate("/checkon")} />
        </Card>
      )}

      <SafetyClock />

      <SawLightning />
      <Btn variant="solid" size="lg" title="Ask Minchu · ಮಿಂಚುವನ್ನು ಕೇಳಿ" sub="Speak or type your question" icon={<Icon name="mic" size={20} color={C.bolt} />} onPress={() => router.push("/ask")} />

      <Card style={{ gap: 12, alignItems: "stretch" }}>
        <Row style={{ justifyContent: "space-between" }}>
          <Kicker>Storm radar · 80 km</Kicker>
          <Text style={{ color: C.faint, fontSize: 11 }}>{live.strikesNearby ? `⚡ ${live.strikesNearby} strikes within ~15 km` : "no strikes nearby"}</Text>
        </Row>
        {village ? <Radar lat={village.lat} lon={village.lon} cells={live.cells} size={Math.min(width - 64, 340)} /> : <T color={C.faint}>Loading village…</T>}
      </Card>

      {village ? (
        <Card style={{ gap: 8 }}>
          <Kicker>Nearest pucca shelter · ಸುರಕ್ಷಿತ ಕಟ್ಟಡ</Kicker>
          <Row>
            <Icon name="building" color={C.good} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T kn weight="700">
                {village.shelter_text?.kn}
              </T>
              <T size={12} color={C.faint}>
                {village.shelter_text?.en}
              </T>
            </View>
          </Row>
          <Row style={{ marginTop: 4 }}>
            <T size={12} color={C.muted}>
              {village.registered > 0 ? `${village.registered} registered · ${village.people?.volunteer ?? 0} volunteer(s) · ` : ""}pop. {village.population.toLocaleString("en-IN")}
            </T>
          </Row>
        </Card>
      ) : null}

      <Btn variant="ghost" title="Lightning safety guide · ಸುರಕ್ಷತೆ" icon={<Icon name="shield" size={16} color={C.good} />} onPress={() => router.push("/guide")} />

      <Card style={{ gap: 8 }}>
        <Kicker>Village feed</Kicker>
        {live.feed.length === 0 ? (
          <T size={12.5} color={C.faint}>
            Alerts, help requests and confirmations for your village appear here.
          </T>
        ) : (
          live.feed.slice(0, 8).map((e, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 8, borderLeftWidth: 2, borderLeftColor: sevColor[e.severity] ?? C.line2, paddingLeft: 8 }}>
              <Text style={{ color: C.faint, fontSize: 11, fontVariant: ["tabular-nums"], width: 40 }}>{new Date(e.ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</Text>
              <Text style={{ color: "#d3dce7", fontSize: 12.5, flex: 1 }}>{e.text}</Text>
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}
