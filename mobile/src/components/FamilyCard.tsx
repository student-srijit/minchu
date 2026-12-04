import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";
import StatusPill from "@/components/StatusPill";
import { Btn, Card, Kicker, Row, T } from "@/components/ui";
import { sendHelp } from "@/lib/helpshare";
import { ageText, household, type HouseholdView } from "@/lib/household";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

/** The farmer home's family card: who is in the household, and during an alert one tap per person (never "everyone at once"). */
export default function FamilyCard() {
  const { settings } = useApp();
  const [view, setView] = useState<HouseholdView | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await household.mine());
    } catch {
      /* offline with nothing saved yet: the card simply stays quiet */
    }
  }, []);

  useEffect(() => {
    if (!settings.personId) return;
    const first = setTimeout(load, 0);
    const t = setInterval(load, 20000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load, settings.personId]);

  async function report(id: number, name: string, status: "safe" | "help") {
    setBusy(id);
    try {
      const r = status === "help" ? await sendHelp(id) : await household.report(id, status);
      setMsg(r.queued ? `${name}: saved on this phone, it will be sent when you are online.` : status === "safe" ? `${name}: recorded safe (reported by you).` : `Help request sent for ${name}.`);
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(null);
    }
  }

  if (!view) return null;
  const live = view.incident?.status === "active";
  const deps = view.dependants;

  return (
    <Card style={{ gap: 10, borderColor: live && deps.some((d) => d.status.status === "unconfirmed") ? C.watch : C.line }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Kicker>My family · ನನ್ನ ಕುಟುಂಬ</Kicker>
        <Btn size="sm" variant="ghost" title="Manage" onPress={() => router.push("/household")} />
      </Row>
      {deps.length === 0 ? (
        <View style={{ gap: 8 }}>
          <T kn size={15}>
            ಮಕ್ಕಳು ಮತ್ತು ಹಿರಿಯರನ್ನು ಸೇರಿಸಿ, ಯಾರೂ ಬಿಟ್ಟುಹೋಗದಂತೆ.
          </T>
          <T size={12.5} color={C.muted}>
            Add children and older relatives, with or without a phone, so Minchu can account for everyone.
          </T>
          <Btn variant="primary" title="Add family members" onPress={() => router.push("/household")} />
        </View>
      ) : (
        deps.map((d) => (
          <View key={d.id} style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.line }}>
            <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T weight="700" size={16}>
                  {d.name}
                </T>
                <T size={12} color={C.faint}>
                  {ageText(d)} · {d.relationship}
                </T>
              </View>
              <StatusPill label={d.status.label} />
            </Row>
            {view.incident ? (
              <Row>
                <Btn size="sm" variant="good" title="Safe · ಸುರಕ್ಷಿತ" disabled={busy === d.id} onPress={() => report(d.id, d.name, "safe")} />
                <Btn
                  size="sm"
                  variant="danger"
                  title="Needs help · ಸಹಾಯ"
                  disabled={busy === d.id}
                  onPress={() => Alert.alert(`Needs help: ${d.name}?`, "This tells your village volunteer right now.", [{ text: "Cancel", style: "cancel" }, { text: "Send help request", style: "destructive", onPress: () => report(d.id, d.name, "help") }])}
                />
              </Row>
            ) : null}
          </View>
        ))
      )}
      {msg ? (
        <T size={12.5} color={C.muted}>
          {msg}
        </T>
      ) : null}
    </Card>
  );
}
