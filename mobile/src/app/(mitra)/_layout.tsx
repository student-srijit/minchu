import { Tabs } from "expo-router/js-tabs";
import Icon, { type IconName } from "@/components/Icon";
import { C } from "@/lib/theme";

const tab = (icon: IconName) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return <Icon name={icon} size={22} color={focused ? C.bolt : C.faint} />;
  };

export default function MitraTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.bolt,
        tabBarInactiveTintColor: C.faint,
        tabBarStyle: { backgroundColor: "#0c1117", borderTopColor: C.line, height: 64, paddingBottom: 8, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700" },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="home" options={{ title: "Status", tabBarIcon: tab("zap") }} />
      <Tabs.Screen name="help" options={{ title: "Help", tabBarIcon: tab("alert") }} />
      <Tabs.Screen name="checkon" options={{ title: "Check-on", tabBarIcon: tab("users") }} />
      <Tabs.Screen name="households" options={{ title: "Families", tabBarIcon: tab("home") }} />
      <Tabs.Screen name="register" options={{ title: "Register", tabBarIcon: tab("userPlus") }} />
      <Tabs.Screen name="report" options={{ title: "Report", tabBarIcon: tab("flag") }} />
    </Tabs>
  );
}
