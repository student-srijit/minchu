import * as Location from "expo-location";
import { useRef, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import Icon from "@/components/Icon";
import { Btn, Card, Field, Kicker, Row, T } from "@/components/ui";
import { reportError, sendLightningReport, thanksText, type Coords } from "@/lib/lightning";
import { useApp } from "@/lib/store";
import { C, R } from "@/lib/theme";

/** A repeat tap within this time is treated as an accident, not a second sighting. */
const DUPLICATE_MS = 60_000;

/**
 * The phone's coarse location, but ONLY if the person has already allowed location (for field reports).
 * This never opens a permission prompt: if it was not allowed, the report simply goes without a location.
 */
async function coarseLocationIfAllowed(): Promise<Coords | null> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 15 * 60 * 1000 });
    const pos =
      last ??
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
      ]));
    return pos ? { lat: pos.coords.latitude, lon: pos.coords.longitude } : null;
  } catch {
    return null;
  }
}

/** Big one-tap "I saw / heard lightning" with a confirm sheet, an optional note, and an honest thank-you. */
export default function SawLightning() {
  const { village } = useApp();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const lastSent = useRef(0);

  async function send() {
    if (busy) return;
    if (Date.now() - lastSent.current < DUPLICATE_MS) {
      setOpen(false);
      setMsg({ ok: true, text: "You just sent a report. Thank you. ಈಗಷ್ಟೇ ವರದಿ ಕಳುಹಿಸಿದ್ದೀರಿ. ಧನ್ಯವಾದ." });
      return;
    }
    setBusy(true);
    try {
      const coords = await coarseLocationIfAllowed();
      const r = await sendLightningReport({ note, coords, villageName: village?.name });
      lastSent.current = Date.now();
      setMsg({ ok: true, text: thanksText(r) });
      setNote("");
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: reportError(e) });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Btn
        variant="primary"
        size="lg"
        title="I saw lightning · ಮಿಂಚು ನೋಡಿದೆ"
        sub="Tell your neighbours and the taluk office"
        icon={<Icon name="zap" size={22} color={C.boltInk} fill={C.boltInk} stroke={1} />}
        onPress={() => {
          setMsg(null);
          setOpen(true);
        }}
      />
      {msg ? (
        <Card style={{ borderColor: msg.ok ? C.good : C.danger }}>
          <T size={14} weight="600" color={msg.ok ? "#7ff08f" : "#ff8a8b"}>
            {msg.ok ? "✓ " : ""}
            {msg.text}
          </T>
        </Card>
      ) : null}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" }}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={{ backgroundColor: C.panel, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: 18, gap: 12, borderTopWidth: 1, borderColor: C.line2 }}>
            <Row>
              <Icon name="zap" size={22} color={C.bolt} />
              <T size={18} weight="800" style={{ flex: 1, minWidth: 0 }}>
                Did you see or hear lightning? · ಮಿಂಚು ನೋಡಿದಿರಾ?
              </T>
            </Row>
            <T size={13.5} color={C.muted}>
              Your report goes on the command centre map and helps check the storm forecast. Only your village and, if you already allowed location, an approximate place (about 1 km) are sent. Not your name or number.
            </T>
            <T kn size={13} color={C.faint}>
              ನಿಮ್ಮ ಊರು ಮತ್ತು (ಅನುಮತಿ ಇದ್ದರೆ) ಸುಮಾರು ಸ್ಥಳ ಮಾತ್ರ ಕಳುಹಿಸಲಾಗುತ್ತದೆ; ಹೆಸರು, ಸಂಖ್ಯೆ ಅಲ್ಲ.
            </T>
            <Kicker>Note (optional)</Kicker>
            <Field value={note} onChangeText={setNote} placeholder="e.g. Very close, near the tank" maxLength={300} multiline style={{ height: 72, textAlignVertical: "top", paddingTop: 12 }} />
            <Row>
              <Btn style={{ flex: 1 }} variant="ghost" title="Cancel · ರದ್ದು" onPress={() => setOpen(false)} />
              <Btn style={{ flex: 1 }} variant="primary" title="Send · ಕಳುಹಿಸಿ" loading={busy} onPress={() => void send()} />
            </Row>
            <T size={11.5} color={C.faint}>
              In danger? Move to a pucca building first, then report. Emergency: 112 · Ambulance: 108.
            </T>
          </View>
        </View>
      </Modal>
    </>
  );
}
