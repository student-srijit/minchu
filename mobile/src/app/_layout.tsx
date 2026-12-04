import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AlertModal from "@/components/AlertModal";
import { AppProvider } from "@/lib/store";
import { C } from "@/lib/theme";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: "fade" }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="onboarding" />
          <Stack.Screen name="(mitra)" />
          <Stack.Screen name="farmer" />
          <Stack.Screen name="settings" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
          <Stack.Screen name="accounts" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
          <Stack.Screen name="guide" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
          <Stack.Screen name="ask" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
          <Stack.Screen name="household" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
        </Stack>
        <AlertModal />
      </AppProvider>
    </SafeAreaProvider>
  );
}
