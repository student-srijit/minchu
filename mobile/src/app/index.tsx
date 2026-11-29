import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

export default function Index() {
  const { loaded, settings } = useApp();
  if (!loaded) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={C.bolt} />
      </View>
    );
  }
  if (!settings.mode || !settings.villageId) return <Redirect href="/onboarding" />;
  if (settings.mode === "farmer") return <Redirect href="/farmer" />;
  return <Redirect href="/home" />;
}
