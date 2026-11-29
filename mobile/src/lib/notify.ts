import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { api } from "./api";

export const CHANNEL_ID = "lightning-alerts";

let ready = false;

/** Foreground display + Android channel + permission. Local notifications work in Expo Go. */
export async function setupNotifications(): Promise<boolean> {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: "Lightning alerts · ಮಿಂಚು ಎಚ್ಚರಿಕೆ",
        description: "Warnings when lightning is about to reach your village",
        importance: AndroidImportance.MAX,
        vibrationPattern: [0, 600, 250, 600, 250, 900],
        lightColor: "#ffd23f",
        enableVibrate: true,
      });
    }
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
    ready = granted;
    return granted;
  } catch {
    ready = false;
    return false;
  }
}

export async function notifyNow(title: string, body: string, data: Record<string, unknown> = {}) {
  if (!ready) return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data, sound: true },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
    });
  } catch {
    /* notifications unavailable */
  }
}

/**
 * Remote push needs a development build on Android (removed from Expo Go in SDK 53)
 * and an EAS projectId. Best effort only - the app also receives alerts over WebSocket.
 */
export async function registerPush(personId: number): Promise<string | null> {
  try {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post("/api/push/register", { person_id: personId, token: data });
    return data;
  } catch {
    return null;
  }
}
