import { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import NetBanner from "@/components/NetBanner";
import StatusPill from "@/components/StatusPill";
import TopBar from "@/components/TopBar";
import { Btn, Card, Chip, Empty, Field, Kicker, Row, T } from "@/components/ui";
import { household, type HouseholdRow, type Individual, type VillageHouseholds } from "@/lib/household";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

type Filter = "" | "help" | "unconfirmed";
type Target = { kind: "person" | "dependant"; id: number; name: string } | null;
const callable = (phone: string) => !!phone && !phone.startsWith("SIM-") && !phone.includes("•");

/** The village volunteer's household view: every individual separately, how each status is known, and a check/notes/escalate panel. */
export default function Households() {
  const { settings, checkonTick } = useApp();
  const [data, setData] = useState<VillageHouseholds | null>(null);
  const [filter, setFilter] = useState<Filter>("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [target, setTarget] = useState<Target>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    if (!settings.villageId) return;
    try {
      setData(await household.village(settings.villageId, filter));
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    }
  }, [settings.villageId, filter]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 15000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load, checkonTick]);

  async function act(fn: () => Promise<{ queued?: boolean } | unknown>, ok: string) {
    try {
      const r = (await fn()) as { queued?: boolean } | undefined;
      setMsg(r && r.queued ? "Saved on this phone. It will be sent when you are online." : ok);
      setNote("");
      setTarget(null);
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "That did not work.");
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} tintColor={C.bolt} />}
      >
        <NetBanner />
        <TopBar title="Households" kn="ಕುಟುಂಬಗಳು" />
        <T size={13} color={C.muted}>
          Every person in your village, one by one. A family&apos;s report is not the same as your own check: only mark someone verified if you have really seen them and it is safe to go.
        </T>
        {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
        {data ? (
          <>
            <Row style={{ flexWrap: "wrap" }}>
              <Chip label={`${data.counts.individuals} people`} />
              <Chip label={`${data.counts.need_help} need help`} tone={data.counts.need_help ? "bad" : undefined} />
              <Chip label={`${data.counts.unconfirmed} not confirmed`} tone={data.counts.unconfirmed ? "warn" : undefined} />
              <Chip label={`${data.counts.safe} safe`} tone="good" />
            </Row>
            <Row style={{ flexWrap: "wrap" }}>
              <Chip label="All" active={filter === ""} onPress={() => setFilter("")} />
              <Chip label="Needs help" active={filter === "help"} onPress={() => setFilter("help")} />
              <Chip label="Not confirmed" active={filter === "unconfirmed"} onPress={() => setFilter("unconfirmed")} />
            </Row>
          </>
        ) : null}
        {msg ? <T size={13} color={C.muted}>{msg}</T> : null}
        {data && data.households.length === 0 ? <Empty title="No households yet" sub="They appear when villagers register and add family." /> : null}
        {data?.households.map((h: HouseholdRow) => (
          <Card key={h.owner_id} style={{ gap: 8, borderColor: h.people.some((p) => p.status.status === "help") ? C.danger : C.line }}>
            <Row style={{ justifyContent: "space-between" }}>
              <T weight="800" size={16} style={{ flex: 1 }}>Household of {h.owner_name}</T>
              {callable(h.owner_phone) ? <Btn size="sm" variant="ghost" title="Call" onPress={() => Linking.openURL(`tel:${h.owner_phone}`)} /> : null}
            </Row>
            {h.people.map((p: Individual) => (
              <View key={`${p.kind}${p.id}`} style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.line }}>
                <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T weight="700">{p.name}</T>
                    <T size={11.5} color={C.faint}>{p.kind === "holder" ? "account holder" : `${p.relationship ?? ""}${p.age != null ? `, ${p.age}` : ""}`}</T>
                  </View>
                  <StatusPill label={p.status.label} />
                </Row>
                <Btn size="sm" variant="ghost" title="Check / note" onPress={() => (setTarget({ kind: p.kind === "holder" ? "person" : "dependant", id: p.id, name: p.name }), setNote(""))} />
              </View>
            ))}
          </Card>
        ))}
        {target ? (
          <Card style={{ gap: 10, borderColor: C.bolt }}>
            <Kicker>{target.name}</Kicker>
            <T size={12} color={C.muted}>Only record a check if you have seen the person and it is safe for you to go.</T>
            <Field value={note} onChangeText={(t) => setNote(t.slice(0, 300))} placeholder="What you saw or did (optional)" multiline />
            <Row>
              <Btn size="sm" variant="good" title="Verified safe" onPress={() => act(() => household.verify(target.kind, target.id, "safe", note), `${target.name}: verified safe.`)} />
              <Btn size="sm" variant="danger" title="Verified needs help" onPress={() => act(() => household.verify(target.kind, target.id, "help", note), `${target.name}: verified needs help.`)} />
            </Row>
            <Row style={{ flexWrap: "wrap" }}>
              <Btn size="sm" variant="solid" title="Save note" disabled={!note.trim()} onPress={() => act(() => household.note(target.kind, target.id, "note", note), "Note saved.")} />
              <Btn size="sm" variant="solid" title="Help given" disabled={!note.trim()} onPress={() => act(() => household.note(target.kind, target.id, "assistance", note), "Recorded.")} />
              <Btn size="sm" variant="solid" title="Escalate to the Boss" disabled={!note.trim()} onPress={() => act(() => household.note(target.kind, target.id, "escalation", note), "Escalated to the Boss.")} />
              <Btn size="sm" variant="ghost" title="Close" onPress={() => setTarget(null)} />
            </Row>
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
