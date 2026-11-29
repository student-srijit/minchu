import { Image, StyleSheet, Text, View } from "react-native";
import { R, type Level } from "@/lib/theme";

const SCENES = {
  clear: require("../../assets/images/scene-clear.jpg"),
  storm: require("../../assets/images/scene-storm.jpg"),
  danger: require("../../assets/images/scene-danger.jpg"),
};

const CAPTIONS = {
  clear: { kn: "ಇಂದು ರಾತ್ರಿ ಸುರಕ್ಷಿತ", en: "All quiet over the village" },
  storm: { kn: "ಗುಡುಗು ಮಳೆ ಹತ್ತಿರ ಬರುತ್ತಿದೆ", en: "A storm is approaching" },
  danger: { kn: "ಮಿಂಚು ಹತ್ತಿರ ಬಡಿಯುತ್ತಿದೆ", en: "Lightning is striking nearby" },
};

/** Illustrated village scene that follows the live threat level. */
export default function SceneBanner({ level, caption = true, stale = false }: { level: Level; caption?: boolean; stale?: boolean }) {
  const key = level === "danger" ? "danger" : level === "warning" || level === "watch" ? "storm" : "clear";
  const c = CAPTIONS[key];
  return (
    <View style={s.wrap}>
      <Image source={SCENES[key]} style={s.img} resizeMode="cover" accessibilityLabel={c.en} />
      {caption && !(stale && key === "clear") ? ( // offline, a saved "all quiet" must not be captioned as if it were live
        <View style={s.cap}>
          <Text style={s.kn}>{c.kn}</Text>
          <Text style={s.en}>{c.en}</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: R.xl, overflow: "hidden", backgroundColor: "#0a0e13", width: "100%", aspectRatio: 1200 / 560 },
  img: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  cap: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "rgba(6,9,14,0.62)" },
  kn: { color: "#fff", fontWeight: "800", fontSize: 15 },
  en: { color: "#c3cfde", fontSize: 11.5, marginTop: 1 },
});
