import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

/**
 * Sign-in tokens are credentials, so they are kept in the platform keystore (Android Keystore / iOS
 * Keychain) through expo-secure-store, never in the plain settings file. There is one token per saved
 * account (so a phone can remember several people). SecureStore does not exist on the web build, so
 * there it falls back to AsyncStorage (a browser has no keystore to use).
 *
 * SecureStore keys may only contain letters, digits, ".", "-" and "_" (Expo SDK 58 docs), which
 * "minchu.token.v2.<personId>" satisfies.
 */
const PREFIX = "minchu.token.v2.";
/** the single token of app versions 1.2.x, moved to a per-account key on first launch of 1.3 */
const LEGACY_KEY = "minchu.token.v1";

const keyFor = (personId: number) => PREFIX + personId;

async function read(key: string): Promise<string | null> {
  try {
    const v = await SecureStore.getItemAsync(key);
    if (v != null) return v;
  } catch {
    /* no keystore here (web): fall through to AsyncStorage */
  }
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function write(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    await AsyncStorage.setItem(key, value);
  }
}

async function remove(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    /* not available here */
  }
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    /* nothing to clear */
  }
}

export const loadToken = (personId: number) => read(keyFor(personId));
export const saveToken = (personId: number, token: string) => write(keyFor(personId), token);
export const clearToken = (personId: number) => remove(keyFor(personId));

export const loadLegacyToken = () => read(LEGACY_KEY);
export const clearLegacyToken = () => remove(LEGACY_KEY);
