import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { Btn, Card, Row, T } from "@/components/ui";
import { api } from "@/lib/api";
import { stopSharing, useSharing } from "@/lib/helpshare";
import { C } from "@/lib/theme";

interface Mine {
  items: { id: number; status: string; ack_by_name: string | null }[];
}

/** Shown while a help request is open: whether your volunteer has seen it, that your live location is being shared, and Stop. */
export default function HelpShareBar() {
  const sharing = useSharing();
  const [mine, setMine] = useState<Mine["items"][number] | null>(null);
  const [vols, setVols] = useState<{ id: number; name: string; phone: string }[]>([]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      try {
        const r = await api.get<Mine>("/api/me/help");
        if (alive) setMine(r.items.find((x) => x.status !== "resolved") ?? null);
      } catch {
        /* offline */
      }
    };
    void run();
    const t = setInterval(run, 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [sharing]);

  useEffect(() => {
    if (!mine) return;
    api
      .get<{ volunteers: { id: number; name: string; phone: string }[] }>("/api/me/volunteers")
      .then((r) => setVols(r.volunteers))
      .catch(() => {});
  }, [mine]);

  if (!mine && !sharing) return null;
  const seen = mine?.status === "acknowledged";
  return (
    <Card style={{ gap: 8, borderColor: seen ? C.good : C.danger }}>
      <T weight="800" size={16} color={seen ? "#7ff08f" : "#ffb08a"}>
        {seen ? `✓ ${mine?.ack_by_name ?? "Your volunteer"} has seen your request and is coming` : "🆘 Your help request was sent to your village volunteer"}
      </T>
      <T kn size={14} color={C.muted}>
        {seen ? "ಸ್ವಯಂಸೇವಕರು ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ನೋಡಿದ್ದಾರೆ, ಬರುತ್ತಿದ್ದಾರೆ." : "ಸಹಾಯದ ವಿನಂತಿ ನಿಮ್ಮ ಊರಿನ ಸ್ವಯಂಸೇವಕರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ."}
      </T>
      {sharing ? (
        <View style={{ gap: 6 }}>
          <T size={13} color={C.good}>📍 Your live location is shared with your volunteer. Keep this app open.</T>
          <Btn size="sm" variant="ghost" title="Stop sharing my location" onPress={stopSharing} />
        </View>
      ) : (
        <T size={12.5} color={C.faint}>Your location is not being shared.</T>
      )}
      <Row style={{ flexWrap: "wrap" }}>
        {vols.map((v) => (
          <Btn key={v.id} size="sm" variant="solid" title={`Call ${v.name}`} onPress={() => Linking.openURL(`tel:${v.phone}`)} />
        ))}
        <Btn size="sm" variant="danger" title="Call 112" onPress={() => Linking.openURL("tel:112")} />
      </Row>
    </Card>
  );
}
