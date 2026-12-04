import { useState } from "react";
import { Text, View } from "react-native";
import TopBar from "@/components/TopBar";
import { Btn, Card, Chip, Field, Kicker, Row, Screen, T } from "@/components/ui";
import VillageSearch from "@/components/VillageSearch";
import { api, type Registered, type VillageHit } from "@/lib/api";
import { useApp } from "@/lib/store";
import { C, LANGS } from "@/lib/theme";

const ROLES = [
  { key: "farmer", label: "Farmer · ರೈತ" },
  { key: "labourer", label: "Labourer · ಕೂಲಿ" },
  { key: "shepherd", label: "Shepherd · ಕುರಿಗಾಹಿ" },
  { key: "volunteer", label: "Volunteer · ಮಿತ್ರ" },
];
const CHANNELS = [
  { key: "telegram", label: "Telegram" },
  { key: "app", label: "Minchu app" },
];

export default function Register() {
  const { village: myVillage } = useApp();
  // undefined = "not chosen yet" -> default to the volunteer's own village
  const [picked, setPicked] = useState<VillageHit | null | undefined>(undefined);
  const village = picked === undefined ? myVillage : picked;
  const [name, setName] = useState("");
  const [nameKn, setNameKn] = useState("");
  const [phone, setPhone] = useState("");
  const [lang, setLang] = useState("kn");
  const [role, setRole] = useState("farmer");
  const [channels, setChannels] = useState<string[]>(["telegram", "app"]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [count, setCount] = useState(0);
  // the new person's sign-in code, shown once (the server keeps only a hash). Not stored on this volunteer's phone.
  const [code, setCode] = useState<{ name: string; token: string } | null>(null);

  const toggle = (c: string) => setChannels((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  async function save() {
    if (!name.trim() || !village) return setMsg({ ok: false, text: "Name and village are required" });
    if (phone.trim() && phone.replace(/\D/g, "").length < 10) return setMsg({ ok: false, text: "Enter a 10-digit mobile number, or leave it empty" });
    setBusy(true);
    setMsg(null);
    setCode(null);
    try {
      const p = await api.post<Registered>("/api/people", { name: name.trim(), name_kn: nameKn.trim(), phone, village_id: village.id, language: lang, role, channels, keypad_phone: false, notes: "Registered by Minchu Mitra" });
      setMsg({ ok: true, text: `✓ ${p.name} registered. Alerts will come in ${LANGS.find((l) => l.key === lang)?.label} when lightning approaches ${village.name}. If they use neither Telegram nor the app, they will be on your check-on list.` });
      setCount((c) => c + 1);
      if (channels.includes("app")) setCode({ name: p.name, token: p.token });
      setName("");
      setNameKn("");
      setPhone("");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <TopBar title="Register" kn="ನೋಂದಣಿ" />
      <T size={13} color={C.muted}>
        Alerts are free and arrive on Telegram or the Minchu app. Someone with neither is not forgotten: they go to the top of your check-on list during a storm, so you can visit them. {count ? `${count} registered this session.` : ""}
      </T>
      <Card style={{ gap: 12 }}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Yellamma" />
        <Field label="ಹೆಸರು (Kannada, optional)" value={nameKn} onChangeText={setNameKn} placeholder="ಬಸಮ್ಮ" />
        <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="98xxx xxxxx" />
        <VillageSearch selected={village} onSelect={setPicked} />
      </Card>
      <Card style={{ gap: 12 }}>
        <Kicker>Language for alerts</Kicker>
        <Row style={{ flexWrap: "wrap" }}>
          {LANGS.map((l) => (
            <Chip key={l.key} label={l.label} active={lang === l.key} onPress={() => setLang(l.key)} />
          ))}
        </Row>
        <Kicker>Role</Kicker>
        <Row style={{ flexWrap: "wrap" }}>
          {ROLES.map((r) => (
            <Chip key={r.key} label={r.label} active={role === r.key} onPress={() => setRole(r.key)} />
          ))}
        </Row>
        <Kicker>Alerts reach them by</Kicker>
        <Row style={{ flexWrap: "wrap" }}>
          {CHANNELS.map((c) => (
            <Chip key={c.key} label={c.label} active={channels.includes(c.key)} onPress={() => toggle(c.key)} />
          ))}
        </Row>
      </Card>
      {msg ? (
        <T size={13} color={msg.ok ? "#7ff08f" : "#ff8a8b"}>
          {msg.text}
        </T>
      ) : null}
      {code ? (
        <Card style={{ gap: 8 }}>
          <Kicker>Sign-in code for {code.name}</Kicker>
          <T size={13} color={C.muted}>
            Only needed if {code.name} will use the Minchu app. Give it to them now: it is shown once and is not saved on this phone.
          </T>
          <View style={{ backgroundColor: C.panel2, borderRadius: 12, padding: 12 }}>
            <Text selectable style={{ color: C.bolt, fontSize: 15, fontWeight: "800" }}>
              {code.token}
            </Text>
          </View>
        </Card>
      ) : null}
      <Btn variant="primary" size="lg" title="Register · ನೋಂದಣಿ ಮಾಡಿ" loading={busy} onPress={save} />
    </Screen>
  );
}
