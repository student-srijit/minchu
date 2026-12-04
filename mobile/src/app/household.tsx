import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";
import HelpShareBar from "@/components/HelpShareBar";
import StatusPill from "@/components/StatusPill";
import { Btn, Card, Chip, Field, Kicker, Row, Screen, T } from "@/components/ui";
import { sendHelp } from "@/lib/helpshare";
import { ageText, household, PHONE_ACCESS, RELATIONSHIPS, type Dependant, type HouseholdView } from "@/lib/household";
import { C } from "@/lib/theme";

const BLANK = { name: "", age: "", relationship: "child", phone_access: "none", notes: "" };

/** My family: add, edit and remove dependants (no phone, login or number needed), and report each person's safety separately. */
export default function Household() {
  const [view, setView] = useState<HouseholdView | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState<{ id: number | null; v: typeof BLANK } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await household.mine());
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function run(fn: () => Promise<{ queued?: boolean } | unknown>, ok: string) {
    setBusy(true);
    setMsg("");
    try {
      const r = (await fn()) as { queued?: boolean } | undefined;
      setMsg(r && r.queued ? "Saved on this phone. It will be sent when you are online." : ok);
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!form) return;
    const v = form.v;
    const age = Number(v.age);
    if (!v.name.trim()) return setMsg("Please enter a name.");
    if (v.age.trim() === "" || !Number.isFinite(age) || age < 0 || age > 120) return setMsg("Please enter an age from 0 to 120.");
    const body = { name: v.name.trim(), age_years: Math.round(age), relationship: v.relationship, phone_access: v.phone_access, notes: v.notes.trim() };
    await run(() => (form.id ? household.edit(form.id, body) : household.add(body)), form.id ? "Saved." : `${body.name} was added.`);
    setForm(null);
  }

  function remove(d: Dependant) {
    Alert.alert(`Remove ${d.name}?`, "Past safety records are kept. During a lightning alert you must confirm.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => run(() => household.remove(d.id, view?.incident?.status === "active"), `${d.name} was removed.`) },
    ]);
  }

  const live = view?.incident?.status === "active";
  const inc = view?.incident;

  return (
    <Screen edges={["top", "bottom"]}>
      <Row style={{ justifyContent: "space-between" }}>
        <T size={22} weight="800">
          My family <T size={15} color={C.muted}>ನನ್ನ ಕುಟುಂಬ</T>
        </T>
        <Btn size="sm" variant="ghost" title="Done" onPress={() => router.back()} />
      </Row>
      <T size={13} color={C.muted}>
        Add children and older relatives, with or without a phone. During an alert, tell us who is safe one person at a time.
      </T>
      {err ? <T color="#ff8a8b">{err}</T> : null}
      {inc ? (
        <Card style={{ borderColor: live ? C.danger : C.line }}>
          <T weight="700">{live ? "Lightning alert active" : "Recent alert (ended)"} · {inc.village}</T>
        </Card>
      ) : null}
      {msg ? <T size={13} color={C.muted}>{msg}</T> : null}
      <HelpShareBar />

      {view ? (
        <Card style={{ gap: 8 }}>
          <Kicker>You · ನೀವು</Kicker>
          <Row style={{ justifyContent: "space-between" }}>
            <T weight="700" size={16}>{view.owner.name}</T>
            <StatusPill label={view.owner.status.label} />
          </Row>
          <Row>
            <Btn size="sm" variant="good" title="I'm safe" disabled={!inc || busy} onPress={() => run(() => household.report("self", "safe"), "Recorded: you are safe.")} />
            <Btn
              size="sm"
              variant="danger"
              title="I need help"
              disabled={!inc || busy}
              onPress={() => Alert.alert("Send a help request?", "Your village volunteer is told right away.", [{ text: "Cancel", style: "cancel" }, { text: "Send", style: "destructive", onPress: () => run(() => sendHelp("self"), "Help request sent. Your live location is shared with your volunteer while this app is open.") }])}
            />
          </Row>
          <T size={12} color={C.faint}>Marking yourself safe does not mark your family.</T>
        </Card>
      ) : null}

      {view?.dependants.map((d) => (
        <Card key={d.id} style={{ gap: 8 }}>
          <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T weight="800" size={17}>{d.seq}. {d.name}</T>
              <T size={12.5} color={C.muted}>{ageText(d)} · {d.relationship} · {PHONE_ACCESS.find((p) => p.key === d.phone_access)?.label}</T>
              {d.notes ? <T size={12} color={C.faint}>Note: {d.notes}</T> : null}
            </View>
            <StatusPill label={d.status.label} />
          </Row>
          <Row style={{ flexWrap: "wrap" }}>
            <Btn size="sm" variant="good" title="Safe" disabled={!inc || busy} onPress={() => run(() => household.report(d.id, "safe"), `${d.name}: recorded safe (reported by you).`)} />
            <Btn
              size="sm"
              variant="danger"
              title="Needs help"
              disabled={!inc || busy}
              onPress={() => Alert.alert(`Needs help: ${d.name}?`, "Your village volunteer is told right away.", [{ text: "Cancel", style: "cancel" }, { text: "Send", style: "destructive", onPress: () => run(() => sendHelp(d.id), `Help request sent for ${d.name}. Your live location is shared with your volunteer while this app is open.`) }])}
            />
            <Btn size="sm" variant="ghost" title="Edit" onPress={() => setForm({ id: d.id, v: { name: d.name, age: d.age === null ? "" : String(d.age), relationship: d.relationship, phone_access: d.phone_access, notes: d.notes } })} />
            <Btn size="sm" variant="ghost" title="Remove" onPress={() => remove(d)} />
          </Row>
        </Card>
      ))}

      {form ? (
        <Card style={{ gap: 12, borderColor: C.bolt }}>
          <Kicker>{form.id ? "Edit family member" : "Add a family member"}</Kicker>
          <Field label="Full name · ಹೆಸರು" value={form.v.name} onChangeText={(t) => setForm({ ...form, v: { ...form.v, name: t } })} maxLength={80} />
          <Field label="Age (years) · ವಯಸ್ಸು" value={form.v.age} keyboardType="number-pad" onChangeText={(t) => setForm({ ...form, v: { ...form.v, age: t.replace(/\D/g, "").slice(0, 3) } })} />
          <T size={12} color={C.muted}>Relationship</T>
          <Row style={{ flexWrap: "wrap" }}>
            {RELATIONSHIPS.map((r) => (
              <Chip key={r} label={r} active={form.v.relationship === r} onPress={() => setForm({ ...form, v: { ...form.v, relationship: r } })} />
            ))}
          </Row>
          <T size={12} color={C.muted}>Phone</T>
          <Row style={{ flexWrap: "wrap" }}>
            {PHONE_ACCESS.map((p) => (
              <Chip key={p.key} label={`${p.label} · ${p.kn}`} active={form.v.phone_access === p.key} onPress={() => setForm({ ...form, v: { ...form.v, phone_access: p.key } })} />
            ))}
          </Row>
          <Field label="Anything a helper should know (optional)" value={form.v.notes} onChangeText={(t) => setForm({ ...form, v: { ...form.v, notes: t.slice(0, 300) } })} multiline />
          <T size={11.5} color={C.faint}>Only your village volunteer and the control room can see this. No phone number, email or login is needed.</T>
          <Row>
            <Btn variant="primary" size="lg" title="Save" loading={busy} onPress={save} style={{ flex: 1 }} />
            <Btn variant="ghost" size="lg" title="Cancel" onPress={() => setForm(null)} />
          </Row>
        </Card>
      ) : (
        <Btn variant="primary" size="lg" title="+ Add a family member" onPress={() => setForm({ id: null, v: BLANK })} />
      )}
    </Screen>
  );
}
