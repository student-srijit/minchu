import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { Btn, Card, Chip, Kicker, Row, T } from "@/components/ui";
import type { VillageHit } from "@/lib/api";
import { distanceKm } from "@/lib/geo";
import { askPermission, FAR_KM, getFix, toHit, type Fix } from "@/lib/location";
import { nearestVillages } from "@/lib/offline/catalog";
import { C } from "@/lib/theme";

/**
 * Registration step 1: pick the village from the phone's location (it asks to allow location the first time), with
 * the nearest villages as one-tap choices (works with no internet), a way to change it, and a clear warning if the
 * chosen village is far from where the phone is. The location is used only to check the distance: the engine keeps
 * the distance, never the position.
 */
export default function LocationCheck({
  village,
  onVillage,
  onFix,
  confirmOther,
  onConfirmOther,
}: {
  village: VillageHit | null;
  onVillage: (v: VillageHit | null) => void;
  onFix: (f: Fix | null) => void;
  confirmOther: boolean;
  onConfirmOther: (b: boolean) => void;
}) {
  const [state, setState] = useState<"idle" | "asking" | "done" | "denied" | "failed">("idle");
  const [fix, setFix] = useState<Fix | null>(null);
  const [near, setNear] = useState<{ v: VillageHit; km: number }[]>([]);
  const started = useRef(false);

  async function locate() {
    setState("asking");
    if ((await askPermission()) !== "granted") {
      setState("denied");
      onFix(null);
      return;
    }
    const f = await getFix(10000, 60 * 1000);
    if (!f) {
      setState("failed");
      onFix(null);
      return;
    }
    const list = nearestVillages(f.lat, f.lon, 5).map((x) => ({ v: toHit(x.v), km: x.km }));
    setFix(f);
    setNear(list);
    setState("done");
    onFix(f);
    if (list.length) onVillage(list[0].v); // the closest one is picked for you: change it below if it is wrong
    onConfirmOther(false);
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const t = setTimeout(() => void locate(), 400); // ask straight away: this is the first thing the person does
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const km = fix && village ? distanceKm(fix.lat, fix.lon, village.lat, village.lon) : null;
  const far = km !== null && km > FAR_KM;

  return (
    <Card style={{ gap: 10 }}>
      <Kicker>Where are you? · ನೀವು ಎಲ್ಲಿದ್ದೀರಿ?</Kicker>
      {state === "asking" ? <T color={C.muted}>Finding your village from your location…</T> : null}
      {state === "denied" ? <T size={13} color={C.muted}>Location is off, so choose your village below. You can allow location any time to check it.</T> : null}
      {state === "failed" ? <T size={13} color={C.muted}>Could not read your location. Try again, or choose your village below.</T> : null}
      {state === "done" ? (
        <View style={{ gap: 8 }}>
          <T size={13} color={C.muted}>Villages nearest to you (tap to change):</T>
          <Row style={{ flexWrap: "wrap" }}>
            {near.map(({ v, km: d }) => (
              <Chip key={v.id} label={`${v.name} · ${d.toFixed(1)} km`} active={village?.id === v.id} onPress={() => (onVillage(v), onConfirmOther(false))} />
            ))}
          </Row>
        </View>
      ) : null}
      <Btn size="sm" variant="ghost" title={state === "done" ? "Use my location again" : "Use my location"} loading={state === "asking"} onPress={locate} />
      {far ? (
        <View style={{ gap: 8, borderWidth: 1, borderColor: C.watch, backgroundColor: C.watch + "1a", borderRadius: 12, padding: 12 }}>
          <T weight="800" color={C.watch}>
            You are about {km!.toFixed(0)} km from {village!.name}
          </T>
          <T size={13} color={C.muted}>
            Alerts are for where you live or work. Choose a village nearer to you, or confirm that you mean another place (for example, family elsewhere).
          </T>
          <Pressable onPress={() => onConfirmOther(!confirmOther)} style={{ flexDirection: "row", alignItems: "center", gap: 10 }} accessibilityRole="checkbox" accessibilityState={{ checked: confirmOther }}>
            <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: confirmOther ? C.bolt : C.line2, backgroundColor: confirmOther ? C.bolt : "transparent", alignItems: "center", justifyContent: "center" }}>
              {confirmOther ? <T weight="900" color={C.boltInk}>✓</T> : null}
            </View>
            <T size={14} style={{ flex: 1 }}>I am registering for another place</T>
          </Pressable>
        </View>
      ) : km !== null ? (
        <T size={12.5} color="#7ff08f">✓ {village!.name} is {km.toFixed(1)} km from you. Location verified.</T>
      ) : null}
    </Card>
  );
}

/** For the registration button: is the chosen village OK given the phone's location? */
export function villageProblem(fix: Fix | null, village: VillageHit | null, confirmOther: boolean): string | null {
  if (!fix || !village) return null;
  const km = distanceKm(fix.lat, fix.lon, village.lat, village.lon);
  return km > FAR_KM && !confirmOther ? `You are about ${km.toFixed(0)} km from ${village.name}. Choose a nearer village, or tick "I am registering for another place".` : null;
}
