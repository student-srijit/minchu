import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useNet } from "@/lib/offline/net";
import { useApp } from "@/lib/store";
import { C, R } from "@/lib/theme";

function ago(ms: number | null): string {
  if (!ms) return "";
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** Tells the user, honestly, when they are offline (showing saved data) or in demo mode. */
export default function NetBanner() {
  const net = useNet();
  const { live, settings } = useApp();

  if (net.demo) {
    return (
      <View style={{ backgroundColor: "#1c1708", borderColor: "#5a4a12", borderWidth: 1, borderRadius: R.md, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Text style={{ color: C.bolt, fontWeight: "800", fontSize: 12, letterSpacing: 0.6 }}>DEMO MODE · ಡೆಮೋ</Text>
        <Text style={{ color: "#d9c97a", fontSize: 12, marginTop: 2 }}>A practice storm is running on this phone. No internet needed. Real alerts need a connection.</Text>
      </View>
    );
  }

  if (!settings.mode) return null;
  // an open live connection means we are online, whatever a single failed request said
  const offline = live.stale || (net.cloud === "offline" && !live.connected);
  if (!offline) return null;

  return (
    <Pressable onPress={() => router.push("/guide")} style={{ backgroundColor: "#1d1517", borderColor: "#5a2a2c", borderWidth: 1, borderRadius: R.md, paddingHorizontal: 12, paddingVertical: 9, gap: 3 }}>
      <Text style={{ color: "#ff9a9b", fontWeight: "800", fontSize: 12.5 }}>OFFLINE · ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ</Text>
      <Text style={{ color: "#e6c4c5", fontSize: 12.5 }}>
        {live.savedAt ? `Showing the last update from ${ago(live.savedAt)}; it may be out of date.` : "Showing saved information only."}
        {net.queued ? ` ${net.queued} action${net.queued > 1 ? "s" : ""} will be sent when you are back online.` : ""}
      </Text>
      <Text style={{ color: "#ffd9a8", fontSize: 12.5, fontWeight: "700" }}>Dark clouds or thunder? Go into a pucca building now. Tap for the safety guide.</Text>
    </Pressable>
  );
}
