import { useCallback, useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { Btn, Card, Kicker, Row, T } from "@/components/ui";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

interface Vol {
  id: number;
  name: string;
  phone: string;
}

/** "Call my village volunteer": the volunteers of your own village, one tap opens the phone's dialer with their number. */
export default function VolunteerCall() {
  const { settings } = useApp();
  const [vols, setVols] = useState<Vol[] | null>(null);

  const load = useCallback(async () => {
    try {
      setVols((await api.get<{ volunteers: Vol[] }>("/api/me/volunteers")).volunteers);
    } catch {
      /* offline with nothing saved: stay quiet */
    }
  }, []);

  useEffect(() => {
    if (!settings.personId) return;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, settings.personId]);

  if (vols === null) return null;
  return (
    <Card style={{ gap: 10 }}>
      <Kicker>Emergency · ತುರ್ತು</Kicker>
      {vols.length === 0 ? (
        <View style={{ gap: 6 }}>
          <T size={14} color={C.muted}>No volunteer is registered for your village yet. In an emergency call 112.</T>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <T size={13} color={C.muted}>Your village volunteer · ನಿಮ್ಮ ಊರಿನ ಸ್ವಯಂಸೇವಕರು</T>
          {vols.map((v) => (
            <Btn key={v.id} variant="solid" size="lg" title={`Call ${v.name}`} sub={v.phone} onPress={() => Linking.openURL(`tel:${v.phone}`)} />
          ))}
        </View>
      )}
      <Row>
        <Btn size="sm" variant="danger" title="Call 112" onPress={() => Linking.openURL("tel:112")} />
        <Btn size="sm" variant="ghost" title="Ambulance 108" onPress={() => Linking.openURL("tel:108")} />
      </Row>
    </Card>
  );
}
