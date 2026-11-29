import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { C, LEVELS, R, type Level } from "@/lib/theme";

/** Big status card: fixed status colour + icon + English + Kannada, ETA countdown, advice. */
/** Offline, a saved "clear" must not read as an all-clear. */
const STALE_CLEAR = {
  kn: "ಕೊನೆಯ ಮಾಹಿತಿ: ಮಿಂಚಿನ ಅಪಾಯ ಇರಲಿಲ್ಲ. ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ, ಮಾಹಿತಿ ಹಳೆಯದಾಗಿರಬಹುದು.",
  en: "Last known: no lightning threat. You are offline, so this may be out of date. Watch the sky.",
};

export default function LevelCard({ level, eta, village, villageKn, large = false, stale = false }: { level: Level; eta: number | null; village?: string; villageKn?: string; large?: boolean; stale?: boolean }) {
  const meta = LEVELS[level] ?? LEVELS.clear;
  const [pulse] = useState(() => new Animated.Value(0));
  const urgent = level === "warning" || level === "danger";

  useEffect(() => {
    if (!urgent) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: level === "danger" ? 450 : 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: level === "danger" ? 450 : 900, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [urgent, level, pulse]);

  const etaTxt = level === "danger" ? "NOW" : eta !== null && eta !== undefined && level !== "clear" ? `${Math.max(1, Math.round(eta))}` : null;

  return (
    <View style={[s.card, { backgroundColor: level === "clear" ? C.panel : meta.color, borderColor: level === "clear" ? C.line : meta.color }, stale && { opacity: 0.72 }]}>
      {urgent && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#ffffff", borderRadius: R.xl, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.16] }) }]} />}
      <View style={s.top}>
        <View style={[s.badge, { backgroundColor: level === "clear" ? C.panel3 : "rgba(0,0,0,0.18)" }]}>
          <Text style={{ color: level === "clear" ? C.muted : meta.ink, fontWeight: "800", fontSize: 12 }}>
            {meta.icon} {meta.label.toUpperCase()}
          </Text>
        </View>
        {village ? (
          <Text numberOfLines={1} style={{ color: level === "clear" ? C.muted : meta.ink, opacity: 0.85, fontSize: 12, fontWeight: "600", flexShrink: 1 }}>
            {village} {villageKn ? `· ${villageKn}` : ""}
          </Text>
        ) : null}
      </View>
      <View style={s.main}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: level === "clear" ? C.text : meta.ink, fontSize: large ? 44 : 34, fontWeight: "800", lineHeight: large ? 66 : 52 }}>{meta.kn}</Text>
          <Text style={{ color: level === "clear" ? C.muted : meta.ink, fontSize: large ? 17 : 14, lineHeight: large ? 26 : 21, fontWeight: "600", opacity: 0.92 }}>{stale && level === "clear" ? STALE_CLEAR.kn : meta.adviceKn}</Text>
          <Text style={{ color: level === "clear" ? C.faint : meta.ink, fontSize: 12.5, marginTop: 4, opacity: 0.8 }}>{stale && level === "clear" ? STALE_CLEAR.en : meta.advice}</Text>
        </View>
        {etaTxt ? (
          <View style={[s.eta, { borderColor: level === "clear" ? C.line2 : "rgba(0,0,0,0.25)" }]}>
            <Text style={{ color: meta.ink, fontSize: etaTxt === "NOW" ? 22 : 34, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{etaTxt}</Text>
            {etaTxt !== "NOW" ? <Text style={{ color: meta.ink, fontSize: 11, fontWeight: "700", opacity: 0.85 }}>{stale ? "last known" : "ನಿಮಿಷ · min"}</Text> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: R.xl, borderWidth: 1, padding: 18, overflow: "hidden" },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  main: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 10 },
  eta: { width: 88, height: 88, borderRadius: 44, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
