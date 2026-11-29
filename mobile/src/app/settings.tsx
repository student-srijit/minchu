import Constants from "expo-constants";
import { router } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import Icon from "@/components/Icon";
import { Btn, Card, Chip, Dot, Field, Kicker, Row, Screen, T } from "@/components/ui";
import { engineUrl, flushOutbox, hasEngine, pingCloud, setEngineUrl } from "@/lib/api";
import { useNet } from "@/lib/offline/net";
import { notifyNow } from "@/lib/notify";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

export default function Settings() {
  const { settings, update, reset, village } = useApp();
  const net = useNet();
  const [advanced, setAdvanced] = useState(false);
  const [url, setUrl] = useState(settings.engineUrl);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const state = net.demo ? { color: C.bolt, text: "Demo mode · practice storm on this phone" } : net.cloud === "online" ? { color: C.good, text: "Connected to the Minchu cloud" } : net.cloud === "offline" ? { color: C.danger, text: "Offline · showing saved data" } : { color: C.faint, text: "Checking…" };

  async function goLive() {
    setBusy(true);
    setStatus(null);
    const h = hasEngine() ? await pingCloud(7000) : null;
    if (h) {
      await update({ demo: false });
      setStatus({ ok: true, text: `Connected · ${h.villages.toLocaleString("en-IN")} villages` });
    } else {
      setStatus({ ok: false, text: hasEngine() ? "Cannot reach the Minchu cloud. Check your internet and try again." : "This app is not linked to a Minchu server yet. Open Advanced to add one." });
    }
    setBusy(false);
  }

  async function saveUrl() {
    setBusy(true);
    setStatus(null);
    const prev = engineUrl();
    setEngineUrl(url);
    const h = await pingCloud(7000);
    if (h) {
      await update({ engineUrl: url.trim().replace(/\/$/, ""), demo: false });
      setStatus({ ok: true, text: `Connected · ${h.villages.toLocaleString("en-IN")} villages · ${h.mode} mode` });
    } else {
      setEngineUrl(prev);
      setStatus({ ok: false, text: "Cannot connect to that address." });
    }
    setBusy(false);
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
        {net.demo ? (
          <Btn variant="primary" title="Use live data" loading={busy} onPress={goLive} />
        ) : (
          <Btn variant="ghost" title="Try the offline demo" onPress={() => update({ demo: true })} />
        )}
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

      <Card style={{ gap: 10 }}>
        <Kicker>This phone</Kicker>
        <T>
          {settings.mode === "mitra" ? "Minchu Mitra (volunteer)" : "Farmer"} · {settings.personName || "-"}
        </T>
        <T size={13} color={C.muted}>
          {village ? `${village.name} ${village.name_kn ? "· " + village.name_kn : ""} · ${village.taluk}` : ""}
        </T>
        <Btn variant="ghost" title="Lightning safety guide" icon={<Icon name="shield" size={16} color={C.good} />} onPress={() => router.push("/guide")} />
        <Btn variant="ghost" title="Test alert notification" icon={<Icon name="zap" size={16} color={C.bolt} />} onPress={() => notifyNow("⚡ Test · ಪರೀಕ್ಷೆ", "Minchu notifications are working on this phone.")} />
        <Btn
          variant="danger"
          title="Switch mode / sign out"
          onPress={async () => {
            await reset();
            router.replace("/onboarding");
          }}
        />
      </Card>

      <Card style={{ gap: 8 }}>
        <Kicker>About</Kicker>
        <T size={13} color={C.muted}>
          Minchu (ಮಿಂಚು, “lightning”) is a last-mile lightning early-warning system for rural Karnataka: storm nowcasting, Kannada voice calls to any phone, press-1-if-safe confirmations, volunteer check-ons and village beacons.
        </T>
        <T size={12} color={C.faint}>
          Version {Constants.expoConfig?.version ?? "1.0.0"} · Village data © OpenStreetMap contributors
        </T>
        {hasEngine() && !net.demo && settings.engineUrl.includes(":8000") ? (
          <Btn variant="ghost" size="sm" title="Open web command centre" onPress={() => Linking.openURL(settings.engineUrl.replace(":8000", ":3000") + "/dashboard")} />
        ) : null}
      </Card>
    </Screen>
  );
}
