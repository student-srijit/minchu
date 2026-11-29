import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Image, Pressable, Text, View } from "react-native";
import Icon from "@/components/Icon";
import SceneBanner from "@/components/SceneBanner";
import { Btn, Card, Chip, Field, Kicker, Row, Screen, T } from "@/components/ui";
import VillageSearch from "@/components/VillageSearch";
import { api, engineUrl, ensureAppChannel, hasEngine, pingCloud, setEngineUrl, type Person, type Registered, type VillageHit } from "@/lib/api";
import { useApp, type Mode } from "@/lib/store";
import { C, LANGS, R } from "@/lib/theme";

type Step = "mode" | "connect" | "mitra" | "farmer";

export default function Onboarding() {
  const { update, notice, clearNotice } = useApp();
  const [step, setStep] = useState<Step>("mode");
  const [mode, setMode] = useState<Mode>("mitra");
  const [checking, setChecking] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [serverErr, setServerErr] = useState("");

  /** Reach the Minchu cloud. Setting up (registering with a village) needs the server once. */
  async function connect(next: Mode) {
    setStep("connect");
    setChecking(true);
    const h = hasEngine() ? await pingCloud(20000) : null; // a sleeping free server can take a while to wake
    setChecking(false);
    if (h) setStep(next);
  }

  /** For district offices running their own server: connect to a typed address. */
  async function connectServer(next: Mode) {
    const prev = engineUrl();
    const url = serverUrl.trim().replace(/\/$/, "");
    if (!url) return setServerErr("Enter the server address");
    setChecking(true);
    setServerErr("");
    setEngineUrl(url);
    const h = await pingCloud(20000);
    setChecking(false);
    if (h) {
      await update({ engineUrl: url });
      setStep(next);
    } else {
      setEngineUrl(prev);
      setServerErr("Cannot connect to that address.");
    }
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
          {notice ? (
            <Card style={{ borderColor: C.bolt, gap: 8 }}>
              <T size={13}>{notice}</T>
              <Btn size="sm" variant="ghost" title="OK" onPress={clearNotice} />
            </Card>
          ) : null}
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
        </>
      )}

      {step === "connect" && (
        <Card style={{ gap: 12 }}>
          {checking ? (
            <Row>
              <ActivityIndicator color={C.bolt} />
              <T color={C.muted} style={{ flex: 1, minWidth: 0 }}>
                Connecting to Minchu… the server can take up to a minute to wake. · ಸಂಪರ್ಕಿಸುತ್ತಿದೆ
              </T>
            </Row>
          ) : (
            <>
              <Kicker>No connection · ಸಂಪರ್ಕ ಇಲ್ಲ</Kicker>
              <T color={C.muted}>
                {hasEngine()
                  ? "Setting up needs the internet once, so Minchu can register you with your village. Check your connection and try again. After that the app keeps working offline."
                  : "This copy of the app is not linked to a Minchu server, so it cannot be set up. Use the server address below, or install the latest release."}
              </T>
              <T kn size={13} color={C.faint}>
                ಮೊದಲ ಬಾರಿ ನೋಂದಣಿಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕು. ನಂತರ ಇಂಟರ್ನೆಟ್ ಇಲ್ಲದಿದ್ದರೂ ಕೆಲಸ ಮಾಡುತ್ತದೆ.
              </T>
              {hasEngine() ? <Btn variant="primary" size="lg" title="Retry · ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ" onPress={() => connect(mode)} /> : null}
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

/** Keep the same words in every place a sign-in code is explained. */
const CODE_NOTE = "Keep this code. You need it to sign in on a new phone. Ask your Minchu operator if you lose it.";
const CODE_NOTE_KN = "ಈ ಕೋಡ್ ಇಟ್ಟುಕೊಳ್ಳಿ. ಹೊಸ ಫೋನ್‌ನಲ್ಲಿ ಸೈನ್ ಇನ್ ಆಗಲು ಬೇಕು.";

type Issued = { code: string; next: "/home" | "/farmer" };

/** Shown once, right after registering: the server will never show this code again. */
function CodeReveal({ issued }: { issued: Issued }) {
  return (
    <Card style={{ gap: 12 }}>
      <Kicker>Your sign-in code · ನಿಮ್ಮ ಕೋಡ್</Kicker>
      <View style={{ backgroundColor: C.panel2, borderRadius: R.md, padding: 14 }}>
        <Text selectable style={{ color: C.bolt, fontSize: 16, fontWeight: "800", letterSpacing: 0.5 }}>
          {issued.code}
        </Text>
      </View>
      <T size={13}>{CODE_NOTE}</T>
      <T kn size={13} color={C.muted}>
        {CODE_NOTE_KN}
      </T>
      <T size={12} color={C.faint}>
        Press and hold the code to copy it. You can also see it later in Settings.
      </T>
      <Btn variant="primary" size="lg" title="I have saved it · ಮುಂದುವರಿಸಿ" onPress={() => router.replace(issued.next)} />
    </Card>
  );
}

/** Sign in on this phone with a code from a registration (or one the operator issued). */
function CodeSignIn({ onBack }: { onBack: () => void }) {
  const { update } = useApp();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function signIn() {
    const token = code.trim();
    if (!token) return setErr("Enter your sign-in code");
    setBusy(true);
    setErr("");
    try {
      const p = await api.post<Person>("/api/auth/login", { token });
      const mitra = p.role === "volunteer" || p.role === "officer";
      await update({ mode: mitra ? "mitra" : "farmer", personId: p.id, personName: p.name, villageId: p.village_id, language: p.language || "kn", token });
      await ensureAppChannel(p);
      router.replace(mitra ? "/home" : "/farmer");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <Kicker>Sign in with your code · ಕೋಡ್ ನಮೂದಿಸಿ</Kicker>
      <Field value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} placeholder="e.g. 123.AbCd…" />
      <T size={12} color={C.faint}>
        The code you were shown when you registered. Lost it? Ask your Minchu operator for a new one.
      </T>
      {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
      <Btn variant="primary" size="lg" title="Sign in · ಸೈನ್ ಇನ್" loading={busy} onPress={signIn} />
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}

function MitraPick({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<"choose" | "code" | "register">("choose");
  if (view === "code") return <CodeSignIn onBack={() => setView("choose")} />;
  if (view === "register") return <VolunteerRegister onBack={() => setView("choose")} />;
  return (
    <Card style={{ gap: 12 }}>
      <Kicker>Minchu Mitra · ಮಿಂಚು ಮಿತ್ರ</Kicker>
      <Btn variant="primary" size="lg" title="New volunteer? Register · ನೋಂದಣಿ" onPress={() => setView("register")} />
      <Btn variant="ghost" title="I already have a sign-in code" onPress={() => setView("code")} />
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}

function VolunteerRegister({ onBack }: { onBack: () => void }) {
  const { update } = useApp();
  const [village, setVillage] = useState<VillageHit | null>(null);
  const [name, setName] = useState("");
  const [nameKn, setNameKn] = useState("");
  const [phone, setPhone] = useState("");
  const [lang, setLang] = useState("kn");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [issued, setIssued] = useState<Issued | null>(null);

  async function register() {
    if (!village || !name.trim()) return setErr("Enter your name and pick your village");
    const digits = phone.replace(/\D/g, "");
    if (phone.trim() && digits.length < 10) return setErr("Enter a 10-digit mobile number, or leave it empty");
    setBusy(true);
    setErr("");
    try {
      const p = await api.post<Registered>("/api/people", {
        name: name.trim(),
        name_kn: nameKn.trim(),
        phone: phone.trim(),
        village_id: village.id,
        language: lang,
        role: "volunteer",
        channels: phone.trim() ? ["app", "sms"] : ["app"],
        keypad_phone: false,
        notes: "Self-registered volunteer in the Minchu app",
      });
      await update({ mode: "mitra", personId: p.id, personName: p.name, villageId: village.id, language: lang, token: p.token });
      setIssued({ code: p.token, next: "/home" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  if (issued) return <CodeReveal issued={issued} />;
  return (
    <Card style={{ gap: 12 }}>
      <Kicker>New volunteer · ಹೊಸ ಮಿತ್ರ</Kicker>
      <VillageSearch selected={village} onSelect={setVillage} />
      <Field label="Your name · ನಿಮ್ಮ ಹೆಸರು" value={name} onChangeText={setName} placeholder="Your name" />
      <Field label="ಹೆಸರು (Kannada, optional)" value={nameKn} onChangeText={setNameKn} placeholder="ಕನ್ನಡದಲ್ಲಿ" />
      <Field label="Mobile number (optional, for SMS)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="98xxx xxxxx" />
      <Row style={{ flexWrap: "wrap" }}>
        {LANGS.map((l) => (
          <Chip key={l.key} label={l.label} active={lang === l.key} onPress={() => setLang(l.key)} />
        ))}
      </Row>
      {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
      <Btn variant="primary" size="lg" title="Register as volunteer · ನೋಂದಣಿ" loading={busy} onPress={register} />
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}

function FarmerPick({ onBack }: { onBack: () => void }) {
  const { update } = useApp();
  const [haveCode, setHaveCode] = useState(false);
  const [village, setVillage] = useState<VillageHit | null>(null);
  const [name, setName] = useState("");
  const [lang, setLang] = useState("kn");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [issued, setIssued] = useState<Issued | null>(null);

  async function register() {
    if (!village || !name.trim()) return setErr("Enter your name and pick your village");
    setBusy(true);
    setErr("");
    try {
      const p = await api.post<Registered>("/api/people", { name: name.trim(), village_id: village.id, language: lang, role: "farmer", channels: ["app"], keypad_phone: false, notes: "Self-registered in the Minchu app" });
      await update({ mode: "farmer", personId: p.id, personName: p.name, villageId: village.id, language: lang, token: p.token });
      setIssued({ code: p.token, next: "/farmer" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  if (issued) return <CodeReveal issued={issued} />;
  if (haveCode) return <CodeSignIn onBack={() => setHaveCode(false)} />;
  return (
    <Card style={{ gap: 12 }}>
      <Kicker>Your village · ನಿಮ್ಮ ಊರು</Kicker>
      <VillageSearch selected={village} onSelect={setVillage} />
      {village ? (
        <>
          <Field label="Your name · ನಿಮ್ಮ ಹೆಸರು" value={name} onChangeText={setName} placeholder="Your name" />
          <Row style={{ flexWrap: "wrap" }}>
            {LANGS.map((l) => (
              <Chip key={l.key} label={l.label} active={lang === l.key} onPress={() => setLang(l.key)} />
            ))}
          </Row>
          {err ? <T color="#ff8a8b" size={12}>{err}</T> : null}
          <Btn variant="primary" size="lg" title="Register · ನೋಂದಣಿ" loading={busy} onPress={register} />
        </>
      ) : null}
      <Btn variant="ghost" title="I already have a sign-in code" onPress={() => setHaveCode(true)} />
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}
