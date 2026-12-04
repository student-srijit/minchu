import Constants from "expo-constants";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Text, View } from "react-native";
import Icon from "@/components/Icon";
import MyVillage from "@/components/MyVillage";
import { Btn, Card, Chip, Dot, Field, Kicker, Row, Screen, T } from "@/components/ui";
import { api, engineUrl, flushOutbox, hasEngine, pingCloud, setEngineUrl } from "@/lib/api";
import { useNet } from "@/lib/offline/net";
import { notifyNow } from "@/lib/notify";
import { useApp } from "@/lib/store";
import { C, R } from "@/lib/theme";

export default function Settings() {
  const { settings, update, village, accounts } = useApp();
  const net = useNet();
  const [advanced, setAdvanced] = useState(false);
  const [url, setUrl] = useState(settings.engineUrl);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const state = net.cloud === "online" ? { color: C.good, text: "Connected to the Minchu cloud" } : net.cloud === "offline" ? { color: C.danger, text: "Offline · showing saved data" } : { color: C.faint, text: "Checking…" };

  async function check() {
    setBusy(true);
    setStatus(null);
    const h = hasEngine() ? await pingCloud(7000) : null;
    setStatus(h ? { ok: true, text: `Connected · ${h.villages.toLocaleString("en-IN")} villages · ${h.mode === "live" ? "live weather" : "drill"} mode` } : { ok: false, text: hasEngine() ? "Cannot reach the Minchu cloud. Check your internet and try again." : "This app is not linked to a Minchu server. Open Advanced to add one." });
    if (h) void flushOutbox();
    setBusy(false);
  }

  async function saveUrl() {
    setBusy(true);
    setStatus(null);
    const prev = engineUrl();
    setEngineUrl(url);
    const h = await pingCloud(7000);
    if (h) {
      await update({ engineUrl: url.trim().replace(/\/$/, "") });
      setStatus({ ok: true, text: `Connected · ${h.villages.toLocaleString("en-IN")} villages · ${h.mode === "live" ? "live weather" : "drill"} mode` });
    } else {
      setEngineUrl(prev);
      setStatus({ ok: false, text: "Cannot connect to that address." });
    }
    setBusy(false);
  }

  /** Replace the sign-in code. The old one stops working everywhere at once (a lost or shared phone). */
  function newCode() {
    Alert.alert("Get a new sign-in code?", "The old code stops working at once, on every phone. This phone gets the new one automatically.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Get new code",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          setCodeMsg(null);
          try {
            const r = await api.post<{ token: string }>("/api/auth/rotate", {});
            await update({ token: r.token });
            setShowCode(true);
            setCodeMsg({ ok: true, text: "New code saved on this phone. Write it down: the old one no longer works." });
          } catch (e) {
            setCodeMsg({ ok: false, text: e instanceof Error ? e.message : "Could not get a new code. Check your internet." });
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <Row style={{ justifyContent: "space-between" }}>
        <T size={22} weight="800">
          Settings <T size={15} color={C.muted}>ಸೆಟ್ಟಿಂಗ್ಸ್</T>
        </T>
        <Btn size="sm" variant="ghost" title="Done" onPress={() => router.back()} />
      </Row>

      <Card style={{ gap: 12 }}>
        <Kicker>Connection</Kicker>
        <Row gap={8}>
          <Dot color={state.color} />
          <T size={14} weight="600" style={{ flex: 1, minWidth: 0 }}>
            {state.text}
          </T>
        </Row>
        {net.queued > 0 ? (
          <Row>
            <T size={12.5} color={C.muted} style={{ flex: 1, minWidth: 0 }}>
              {net.queued} saved action{net.queued > 1 ? "s" : ""} waiting to be sent
            </T>
            <Btn size="sm" variant="ghost" title="Send now" onPress={() => flushOutbox()} />
          </Row>
        ) : null}
        {status ? (
          <T size={12.5} color={status.ok ? "#7ff08f" : "#ff8a8b"}>
            {status.text}
          </T>
        ) : null}
        <Btn variant="ghost" title="Check connection" loading={busy} onPress={check} />
        <T size={12} color={C.faint}>
          The app keeps working without internet: it shows the last saved information, reads alerts aloud with the phone&apos;s own voice, and sends your &quot;I&apos;m safe&quot; and reports as soon as you are back online.
        </T>
        <Chip label={advanced ? "Hide advanced" : "Advanced · server address"} onPress={() => setAdvanced((a) => !a)} />
        {advanced ? (
          <>
            <Field label="Minchu server address" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://minchu.example.com" />
            <T size={12} color={C.faint}>
              Only needed for testing or for a district office running its own server. Normal users never need this.
            </T>
            <Btn variant="primary" title="Save & test" loading={busy} onPress={saveUrl} />
          </>
        ) : null}
      </Card>

      <MyVillage />

      <Card style={{ gap: 10 }}>
        <Kicker>Account · ಖಾತೆ</Kicker>
        <T>
          {settings.mode === "mitra" ? "Minchu Mitra (volunteer)" : "Farmer"} · {settings.personName || "-"}
        </T>
        <T size={13} color={C.muted}>
          {village ? `${village.name} ${village.name_kn ? "· " + village.name_kn : ""} · ${village.taluk}` : ""}
        </T>
        <Btn variant="ghost" title="Lightning safety guide" icon={<Icon name="shield" size={16} color={C.good} />} onPress={() => router.push("/guide")} />
        <Btn variant="ghost" title="Test alert notification" icon={<Icon name="zap" size={16} color={C.bolt} />} onPress={() => notifyNow("⚡ Test · ಪರೀಕ್ಷೆ", "Minchu notifications are working on this phone.")} />
        <Btn variant="primary" title="Switch account · ಖಾತೆ ಬದಲಿಸಿ" onPress={() => router.push("/accounts")} />
        <T size={12} color={C.faint}>
          {accounts.length > 1 ? `${accounts.length} accounts are saved on this phone. Switching needs no code and works offline.` : "Add a second account (a farmer and a volunteer, or a family member) and switch between them without typing a code."}
        </T>
      </Card>

      {settings.token ? (
        <Card style={{ gap: 10 }}>
          <Kicker>Sign-in code · ಕೋಡ್</Kicker>
          <T size={13} color={C.muted}>
            This code is what proves the phone is you. Keep it private. You need it to sign in on a new phone; if you lose it, ask your Minchu operator.
          </T>
          {showCode ? (
            <View style={{ backgroundColor: C.panel2, borderRadius: R.md, padding: 12 }}>
              <Text selectable style={{ color: C.bolt, fontSize: 15, fontWeight: "800" }}>
                {settings.token}
              </Text>
            </View>
          ) : null}
          {codeMsg ? (
            <T size={12.5} color={codeMsg.ok ? "#7ff08f" : "#ff8a8b"}>
              {codeMsg.text}
            </T>
          ) : null}
          <Btn variant="ghost" title={showCode ? "Hide my code" : "Show my code"} onPress={() => setShowCode((v) => !v)} />
          <Btn variant="ghost" title="Get a new code" loading={busy} onPress={newCode} />
        </Card>
      ) : null}

      <Card style={{ gap: 8 }}>
        <Kicker>About</Kicker>
        <T size={13} color={C.muted}>
          Minchu (ಮಿಂಚು, “lightning”) is a last-mile lightning early-warning system for rural Karnataka: storm nowcasting, Kannada voice alerts, one-tap safe confirmations, volunteer check-ons and village beacons.
        </T>
        <T size={12} color={C.faint}>
          Version {Constants.expoConfig?.version ?? "1.3.0"} · Village data © OpenStreetMap contributors
        </T>
        {hasEngine() && settings.engineUrl.includes(":8000") ? (
          <Btn variant="ghost" size="sm" title="Open web command centre" onPress={() => Linking.openURL(settings.engineUrl.replace(":8000", ":3000") + "/dashboard")} />
        ) : null}
      </Card>
    </Screen>
  );
}
