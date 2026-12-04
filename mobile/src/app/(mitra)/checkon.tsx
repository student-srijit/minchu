import { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Icon from "@/components/Icon";
import NetBanner from "@/components/NetBanner";
import TopBar from "@/components/TopBar";
import { Btn, Card, Chip, Empty, Row, T } from "@/components/ui";
import { api, type CheckonItem } from "@/lib/api";
import { useApp } from "@/lib/store";
import { C, R } from "@/lib/theme";

interface CheckonResp {
  counts: { help: number; escalated: number; pending: number };
  items: CheckonItem[];
}

const callable = (phone: string) => !!phone && !phone.startsWith("SIM-") && !phone.includes("•");

export default function Checkon() {
  const { settings, checkonTick } = useApp();
  const [data, setData] = useState<CheckonResp | null>(null);
  const [err, setErr] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!settings.personId) return;
    try {
      setData(await api.get<CheckonResp>("/api/checkon?limit=300"));
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    }
  }, [settings.personId]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 10000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load, checkonTick]);

  async function mark(it: CheckonItem, outcome: "safe" | "help") {
    const key = `${it.alert_id}-${it.person.id}`;
    setBusy(key);
    try {
      await api.post("/api/checkon/mark", { alert_id: it.alert_id, person_id: it.person.id, outcome });
      setData((d) => (d ? { ...d, items: outcome === "safe" ? d.items.filter((x) => `${x.alert_id}-${x.person.id}` !== key) : d.items.map((x) => (`${x.alert_id}-${x.person.id}` === key ? { ...x, status: "help", priority: 0 } : x)) } : d));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.bolt} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} />}
      >
        <TopBar title="Check-on" kn="ವಿಚಾರಿಸಿ" />
        <NetBanner />
        <T size={13} color={C.muted}>
          People in your village who have not confirmed they are safe. Anyone asking for help is at the top, then people the alert could not reach (no Telegram or app). Visit or phone them.
        </T>
        {data ? (
          <Row style={{ flexWrap: "wrap" }}>
            <Chip label={`${data.counts.help} need help · ಸಹಾಯ`} tone="bad" />
            <Chip label={`${data.counts.escalated} unreachable`} tone="warn" />
            <Chip label={`${data.counts.pending} not yet safe`} />
          </Row>
        ) : null}
        {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
        {data && data.items.length === 0 ? <Empty title="Everyone is accounted for ✓" sub="When a warning goes out, anyone who hasn't confirmed safe shows up here." /> : null}
        {data?.items.map((it) => {
          const key = `${it.alert_id}-${it.person.id}`;
          const isHelp = it.status === "help";
          return (
            <Card key={key} style={[{ gap: 10 }, isHelp && { borderColor: C.danger, backgroundColor: "#1d1214" }]}>
              <Row style={{ alignItems: "flex-start" }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: isHelp ? C.danger : C.panel3, alignItems: "center", justifyContent: "center" }}>
                  {isHelp ? <Icon name="help" color="#fff" /> : <Text style={{ color: C.text, fontWeight: "800" }}>{it.person.name.slice(0, 1)}</Text>}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T weight="700" size={15.5}>
                    {it.person.name} {it.person.name_kn ? <Text style={{ color: C.muted, fontWeight: "500" }}>{it.person.name_kn}</Text> : null}
                  </T>
                  <T size={12} color={C.faint}>
                    {it.person.role} · {it.village} · {it.person.keypad_phone ? "keypad phone" : "smartphone"}
                  </T>
                  <T size={12.5} color={isHelp ? "#ff9a9b" : it.escalated ? "#ffd06b" : C.muted} style={{ marginTop: 2 }}>
                    {isHelp ? "Asked for help · ಸಹಾಯ ಬೇಕು" : it.escalated ? it.attempts ? `No answer after ${it.attempts} tries · ಉತ್ತರವಿಲ್ಲ` : `Alert could not reach them (no Telegram or app) · ತಲುಪಿಲ್ಲ` : `Status: ${it.status.replace("_", " ")}`}
                  </T>
                </View>
              </Row>
              <Row>
                {callable(it.person.phone) ? (
                  <Btn size="sm" variant="ghost" title="Call" icon={<Icon name="phone" size={14} />} onPress={() => Linking.openURL(`tel:${it.person.phone}`)} />
                ) : null}
                <Btn style={{ flex: 1 }} size="sm" variant="good" title="Safe · ಸುರಕ್ಷಿತ" loading={busy === key} onPress={() => mark(it, "safe")} />
                {!isHelp ? <Btn style={{ flex: 1 }} size="sm" variant="help" title="Needs help" onPress={() => mark(it, "help")} /> : null}
              </Row>
            </Card>
          );
        })}
        <View style={{ height: 8, borderRadius: R.sm }} />
      </ScrollView>
    </SafeAreaView>
  );
}
