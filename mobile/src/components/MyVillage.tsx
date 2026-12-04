import { useState } from "react";
import { Alert, View } from "react-native";
import VillageSearch from "@/components/VillageSearch";
import { Btn, Card, Kicker, T } from "@/components/ui";
import { api, ApiError, type VillageHit } from "@/lib/api";
import { askPermission, FAR_KM, getFix, toHit, type Fix } from "@/lib/location";
import { nearestVillages } from "@/lib/offline/catalog";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

interface Moved {
  id: number;
  name: string;
  role: string;
  village_id: number;
  language?: string;
  village?: string | null;
  location_verified: boolean | null;
  distance_km: number | null;
}

/** Settings: where I live. Update it from my location, or choose another village. Moving takes my family with me. */
export default function MyVillage() {
  const { settings, village, signIn } = useApp();
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function move(v: VillageHit, fix: Fix | null, confirmOther = false) {
    setBusy(true);
    try {
      const out = await api.patch<Moved>("/api/me/village", { village_id: v.id, ...(fix ? { lat: fix.lat, lon: fix.lon } : {}), confirm_other: confirmOther });
      if (settings.token) await signIn({ id: out.id, name: out.name, role: out.role, village_id: out.village_id, language: out.language, village: out.village }, settings.token, out.village ?? v.name);
      setMsg(`Your village is now ${out.village ?? v.name}.${out.location_verified ? " Location verified." : ""}`);
      setPicking(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        Alert.alert("This village is far from you", e.message, [{ text: "Choose another", style: "cancel" }, { text: "I mean another place", onPress: () => void move(v, fix, true) }]);
      } else setMsg(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  async function fromLocation() {
    setMsg("");
    if ((await askPermission()) !== "granted") return setMsg("Location is off. Allow it in the phone settings, or choose a village below.");
    const fix = await getFix(10000, 60 * 1000);
    if (!fix) return setMsg("Could not read your location. Try again outside, or choose a village below.");
    const best = nearestVillages(fix.lat, fix.lon, 1)[0];
    if (!best) return setMsg("No village found near you.");
    if (best.v.id === settings.villageId) return setMsg(`You are already registered for ${best.v.name} (${best.km.toFixed(1)} km from you). Location verified.`);
    Alert.alert(`Move to ${best.v.name}?`, `${best.v.name} is the village nearest to you (${best.km.toFixed(1)} km). Your family members move with you.`, [{ text: "Cancel", style: "cancel" }, { text: "Move", onPress: () => void move(toHit(best.v), fix) }]);
  }

  async function choose(v: VillageHit | null) {
    if (!v) return;
    if (v.id === settings.villageId) return setMsg("That is already your village.");
    const fix = await getFix(6000, 5 * 60 * 1000); // if the phone knows where it is, the server checks the distance
    void move(v, fix);
  }

  return (
    <Card style={{ gap: 10 }}>
      <Kicker>My village · ನನ್ನ ಊರು</Kicker>
      <T weight="700">{village ? `${village.name}${village.name_kn ? " · " + village.name_kn : ""} · ${village.taluk}` : "Not set"}</T>
      <View style={{ gap: 8 }}>
        <Btn variant="ghost" title="Update from my location" loading={busy} onPress={fromLocation} />
        <Btn variant="ghost" title={picking ? "Close" : "Choose another village"} onPress={() => setPicking((p) => !p)} />
      </View>
      {picking ? <VillageSearch selected={null} onSelect={choose} label="Search a village" /> : null}
      {msg ? <T size={12.5} color={C.muted}>{msg}</T> : null}
      <T size={11.5} color={C.faint}>If you are more than {FAR_KM} km from the village you pick, you are asked to confirm. Your family members move with you.</T>
    </Card>
  );
}
