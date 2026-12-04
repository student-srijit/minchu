import { useCallback, useEffect, useState } from "react";
import { Alert, Linking, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import NetBanner from "@/components/NetBanner";
import TopBar from "@/components/TopBar";
import { Btn, Card, Chip, Empty, Kicker, Row, T } from "@/components/ui";
import { api } from "@/lib/api";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

interface Item {
  id: number;
  status: "open" | "acknowledged" | "resolved";
  age_min: number;
  person: { id: number; name: string; phone: string } | null;
  dependant: { id: number; name: string } | null;
  ack_by_name: string | null;
  location: { lat: number; lon: number; age_s: number | null; live: boolean; distance_km: number | null; maps_url: string } | null;
}

interface Inbox {
  counts: { open: number; acknowledged: number };
  items: Item[];
}

const callable = (phone: string) => !!phone && !phone.startsWith("SIM-") && !phone.includes("•");
const ago = (s: number | null) => (s === null ? "" : s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`);

/** The volunteer's help inbox: who needs help, where they are right now, and one tap to call (the phone's dialer opens) or navigate. */
export default function Help() {
  const { checkonTick } = useApp();
  const [data, setData] = useState<Inbox | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.get<Inbox>("/api/village/help?status=open"));
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 8000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load, checkonTick]);

  async function act(it: Item, what: "ack" | "resolve") {
    try {
      await api.post(`/api/village/help/${it.id}/${what}`, {});
      setMsg(what === "ack" ? "Marked: you are coming. The person has been told." : "Closed. Their shared location was deleted.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "That did not work.");
    }
  }

  function navigate(it: Item) {
    if (!it.location) return;
    const { lat, lon } = it.location;
    const label = encodeURIComponent(it.person?.name ?? "Help request");
    void Linking.openURL(`geo:${lat},${lon}?q=${lat},${lon}(${label})`).catch(() => Linking.openURL(it.location!.maps_url));
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} tintColor={C.bolt} />}
      >
        <NetBanner />
        <TopBar title="Help" kn="ಸಹಾಯ" />
        {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
        {msg ? <T size={13} color={C.muted}>{msg}</T> : null}
        {data ? (
          <Row style={{ flexWrap: "wrap" }}>
            <Chip label={`${data.counts.open} waiting`} tone={data.counts.open ? "bad" : undefined} />
            <Chip label={`${data.counts.acknowledged} on the way`} tone={data.counts.acknowledged ? "warn" : undefined} />
          </Row>
        ) : null}
        {data && data.items.length === 0 ? <Empty title="No one needs help right now" sub="A request appears here the moment someone in your village presses I need help." /> : null}
        {data?.items.map((it) => (
          <Card key={it.id} style={{ gap: 8, borderColor: it.status === "open" ? C.danger : C.watch }}>
            <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T weight="800" size={17}>
                  {it.dependant ? `${it.dependant.name} (family of ${it.person?.name})` : it.person?.name}
                </T>
                <T size={12.5} color={C.muted}>Needs help · {it.age_min < 1 ? "just now" : `${Math.round(it.age_min)} min ago`}</T>
              </View>
              <Chip label={it.status === "open" ? "WAITING" : `${it.ack_by_name ?? "someone"} is coming`} tone={it.status === "open" ? "bad" : "warn"} />
            </Row>
            {it.location ? (
              <View>
                <Kicker>Location</Kicker>
                <T size={13} color={it.location.live ? "#7ff08f" : C.watch}>
                  {it.location.live ? "● Live" : "○ Last seen"} · updated {ago(it.location.age_s)}
                  {it.location.distance_km !== null ? ` · ${it.location.distance_km} km from the village centre` : ""}
                </T>
              </View>
            ) : (
              <T size={12.5} color={C.faint}>No location shared yet.</T>
            )}
            <Row style={{ flexWrap: "wrap" }}>
              {it.person && callable(it.person.phone) ? <Btn size="sm" variant="primary" title={`Call ${it.person.name}`} onPress={() => Linking.openURL(`tel:${it.person!.phone}`)} /> : <T size={12} color={C.faint}>No phone number on file.</T>}
              {it.location ? <Btn size="sm" variant="solid" title="Navigate" onPress={() => navigate(it)} /> : null}
              {it.status === "open" ? <Btn size="sm" variant="good" title="I am coming" onPress={() => act(it, "ack")} /> : null}
              <Btn size="sm" variant="ghost" title="Resolve" onPress={() => Alert.alert("Close this request?", "Only close it when the person is safe. Their shared location will be deleted.", [{ text: "Not yet", style: "cancel" }, { text: "Resolve", onPress: () => act(it, "resolve") }])} />
            </Row>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
