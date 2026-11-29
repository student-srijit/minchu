import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, Text, View } from "react-native";
import Icon from "@/components/Icon";
import { Btn, Card, Chip, Field, Kicker, Row, Screen, T } from "@/components/ui";
import SceneBanner from "@/components/SceneBanner";
import VillageSearch from "@/components/VillageSearch";
import { api, engineUrl, ensureAppChannel, hasEngine, pingCloud, setEngineUrl, type Person, type VillageHit } from "@/lib/api";
import { useApp, type Mode } from "@/lib/store";
import { C, LANGS, R } from "@/lib/theme";

type Step = "mode" | "connect" | "mitra" | "farmer";

export default function Onboarding() {
  const { update } = useApp();
  const [step, setStep] = useState<Step>("mode");
  const [mode, setMode] = useState<Mode>("mitra");
  const [checking, setChecking] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [serverErr, setServerErr] = useState("");

  /** Reach the Minchu cloud; if it cannot be reached the user can still continue in demo mode. */
  async function connect(next: Mode) {
    setStep("connect");
    setChecking(true);
    const h = hasEngine() ? await pingCloud(7000) : null;
    setChecking(false);
    if (h) {
      await update({ demo: false });
      setStep(next);
    }
  }

  /** For district offices running their own server: connect to a typed address. */
  async function connectServer(next: Mode) {
    const prev = engineUrl();
    const url = serverUrl.trim().replace(/\/$/, "");
    if (!url) return setServerErr("Enter the server address");
    setChecking(true);
    setServerErr("");
    setEngineUrl(url);
    const h = await pingCloud(7000);
    setChecking(false);
    if (h) {
      await update({ engineUrl: url, demo: false });
      setStep(next);
    } else {
      setEngineUrl(prev);
      setServerErr("Cannot connect to that address.");
    }
  }

  async function enterDemo(next: Mode) {
    await update({ demo: true });
    setStep(next);
  }

  return (
    <Screen>
      <View style={{ alignItems: "center", marginTop: 12, marginBottom: 6, gap: 10 }}>
        <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: C.bolt, alignItems: "center", justifyContent: "center", shadowColor: C.bolt, shadowOpacity: 0.5, shadowRadius: 20, elevation: 8 }}>
          <Icon name="zap" size={34} color={C.boltInk} fill={C.boltInk} stroke={1} />
        </View>
        <Text style={{ color: C.text, fontSize: 28, fontWeight: "800" }}>
          Minchu <Text style={{ color: C.muted, fontWeight: "600" }}>ಮಿಂಚು</Text>
        </Text>
        <T color={C.muted} style={{ textAlign: "center" }}>
          The lightning alert that reaches the field
        </T>
        <T kn color={C.faint} size={13} style={{ textAlign: "center" }}>
          ಹೊಲದಲ್ಲಿರುವವರಿಗೂ ತಲುಪುವ ಮಿಂಚು ಎಚ್ಚರಿಕೆ
        </T>
      </View>

      {step === "mode" && (
        <>
          <SceneBanner level="watch" caption={false} />
          <Kicker>Who is using this phone?</Kicker>
          {(
            [
              { key: "mitra", icon: "users", img: require("../../assets/images/mode-mitra.jpg"), title: "Minchu Mitra · ಮಿಂಚು ಮಿತ್ರ", body: "Village volunteer: see storms coming, check on people who haven't confirmed safe, register villagers, report strikes." },
              { key: "farmer", icon: "home", img: require("../../assets/images/mode-farmer.jpg"), title: "Farmer · ರೈತ", body: "Get a loud alert with a Kannada voice message when lightning is coming, and tell the taluk office you are safe with one tap." },
            ] as const
          ).map((o) => (
            <Pressable key={o.key} onPress={() => setMode(o.key)}>
              <Card style={[{ flexDirection: "row", gap: 14, alignItems: "flex-start" }, mode === o.key && { borderColor: C.bolt, backgroundColor: "#16180f" }]}>
                <Image source={o.img} style={{ width: 64, height: 64, borderRadius: 14, opacity: mode === o.key ? 1 : 0.7 }} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <T weight="700" size={16}>
                    {o.title}
                  </T>
                  <T color={C.muted} size={13}>
                    {o.body}
                  </T>
                </View>
              </Card>
            </Pressable>
          ))}
          <Btn variant="primary" size="lg" title="Continue · ಮುಂದುವರಿಸಿ" onPress={() => connect(mode)} />
          <Btn variant="ghost" title="No internet? Try the offline demo · ಆಫ್‌ಲೈನ್ ಡೆಮೋ" onPress={() => enterDemo(mode)} />
        </>
      )}

      {step === "connect" && (
        <Card style={{ gap: 12 }}>
          {checking ? (
            <Row>
              <ActivityIndicator color={C.bolt} />
              <T color={C.muted}>Connecting to Minchu… · ಸಂಪರ್ಕಿಸುತ್ತಿದೆ</T>
            </Row>
          ) : (
            <>
              <Kicker>{hasEngine() ? "Can't reach Minchu right now" : "Offline demo"}</Kicker>
              <T color={C.muted}>
                {hasEngine()
                  ? "There is no internet, or the Minchu server is not reachable. You can still use the app: the offline demo runs a practice storm on your phone. Real alerts need a connection."
                  : "This copy of the app is not linked to a Minchu server, so it opens in offline demo mode: a practice storm runs on your phone with no internet."}
              </T>
              <T kn size={13} color={C.faint}>
                ಇಂಟರ್ನೆಟ್ ಇಲ್ಲದಿದ್ದರೂ ಡೆಮೋ ಬಳಸಬಹುದು.
              </T>
              <Btn variant="primary" size="lg" title="Use offline demo · ಡೆಮೋ" onPress={() => enterDemo(mode)} />
              {hasEngine() ? <Btn variant="ghost" title="Try again" onPress={() => connect(mode)} /> : null}
              <Btn variant="ghost" title="Back" onPress={() => setStep("mode")} />
              <Chip label={showServer ? "Hide server address" : "Advanced · server address"} onPress={() => setShowServer((v) => !v)} />
              {showServer ? (
                <>
                  <Field value={serverUrl} onChangeText={setServerUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://minchu.example.com" />
                  {serverErr ? <T color="#ff8a8b" size={12}>{serverErr}</T> : null}
                  <Btn variant="ghost" title="Connect to this server" onPress={() => connectServer(mode)} />
                </>
              ) : null}
            </>
          )}
        </Card>
      )}

      {step === "mitra" && <MitraPick onBack={() => setStep("mode")} />}
      {step === "farmer" && <FarmerPick onBack={() => setStep("mode")} />}
    </Screen>
  );
}

function MitraPick({ onBack }: { onBack: () => void }) {
  const { update } = useApp();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const params = new URLSearchParams({ role: "volunteer", limit: "30" });
      if (q.trim()) params.set("q", q.trim());
      else params.set("real", "true");
      api
        .get<{ items: Person[] }>(`/api/people?${params}`)
        .then((r) => (setPeople(r.items), setErr("")))
        .catch((e: Error) => setErr(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function choose(p: Person) {
    setSaving(p.id);
    try {
      await ensureAppChannel(p);
      await update({ mode: "mitra", personId: p.id, personName: p.name, villageId: p.village_id, language: p.language || "kn" });
      router.replace("/home");
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <Kicker>Pick yourself · ನಿಮ್ಮ ಹೆಸರು</Kicker>
      <Field value={q} onChangeText={setQ} placeholder="Search volunteers by name" autoCorrect={false} />
      {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
      {people.map((p) => (
        <Pressable key={p.id} onPress={() => choose(p)} style={({ pressed }) => ({ flexDirection: "row", gap: 12, alignItems: "center", padding: 12, borderRadius: R.md, backgroundColor: pressed ? C.panel3 : C.panel2 })}>
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: C.panel3, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: C.bolt, fontWeight: "800" }}>{p.name.slice(0, 1)}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T weight="700">
              {p.name} {p.name_kn ? <Text style={{ color: C.muted, fontWeight: "400" }}>· {p.name_kn}</Text> : null}
            </T>
            <T size={12} color={C.faint}>
              {p.village} · {p.taluk} {p.notes ? `· ${p.notes}` : ""}
            </T>
          </View>
          {p.is_demo ? <Chip label="demo" tone="warn" /> : p.is_synthetic ? <Chip label="simulated" /> : null}
          {saving === p.id ? <T color={C.bolt}>…</T> : <Icon name="chevron" size={16} color={C.faint} />}
        </Pressable>
      ))}
      {!people.length && !err ? <T color={C.faint} size={12}>No volunteers found. Try searching a name.</T> : null}
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}

function FarmerPick({ onBack }: { onBack: () => void }) {
  const { update } = useApp();
  const [village, setVillage] = useState<VillageHit | null>(null);
  const [name, setName] = useState("");
  const [lang, setLang] = useState("kn");
  const [existing, setExisting] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!village) return;
    api
      .get<{ items: Person[] }>(`/api/people?village_id=${village.id}&real=true&limit=20`)
      .then((r) => setExisting(r.items.filter((p) => p.role !== "volunteer")))
      .catch(() => setExisting([]));
  }, [village]);

  async function finish(personId: number, personName: string, language: string) {
    if (!village) return;
    await update({ mode: "farmer", personId, personName, villageId: village.id, language });
    router.replace("/farmer");
  }

  async function register() {
    if (!village || !name.trim()) return setErr("Enter your name and pick your village");
    setBusy(true);
    setErr("");
    try {
      const p = await api.post<Person>("/api/people", { name: name.trim(), village_id: village.id, language: lang, role: "farmer", channels: ["app"], keypad_phone: false, notes: "Self-registered in the Minchu app" });
      await finish(p.id, p.name, lang);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <Kicker>Your village · ನಿಮ್ಮ ಊರು</Kicker>
      <VillageSearch selected={village} onSelect={setVillage} />
      {village && existing.length > 0 ? (
        <View style={{ gap: 8 }}>
          <T size={12} color={C.muted}>
            Already registered here? Tap your name:
          </T>
          <Row style={{ flexWrap: "wrap" }}>
            {existing.map((p) => (
              <Chip key={p.id} label={`${p.name}${p.is_demo ? " (demo)" : ""}`} onPress={() => ensureAppChannel(p).then(() => finish(p.id, p.name, p.language))} />
            ))}
          </Row>
        </View>
      ) : null}
      {village ? (
        <>
          <Field label="Your name · ನಿಮ್ಮ ಹೆಸರು" value={name} onChangeText={setName} placeholder="Basamma" />
          <Row style={{ flexWrap: "wrap" }}>
            {LANGS.map((l) => (
              <Chip key={l.key} label={l.label} active={lang === l.key} onPress={() => setLang(l.key)} />
            ))}
          </Row>
          {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
          <Btn variant="primary" size="lg" title="Register · ನೋಂದಣಿ" loading={busy} onPress={register} />
        </>
      ) : null}
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}
