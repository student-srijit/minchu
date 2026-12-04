import { router } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import AccountCard from "@/components/AccountCard";
import CodeSignIn from "@/components/CodeSignIn";
import { Btn, Card, Kicker, Row, Screen, T } from "@/components/ui";
import type { Profile } from "@/lib/accounts";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

const routeFor = (p: Profile) => (p.mode === "mitra" ? "/home" : "/farmer");

/** Remembered accounts on this phone: switch between them (no code to type), add one, or remove one. */
export default function Accounts() {
  const { accounts, activeId, switchTo, signOut, removeAccount, removeAll, notice, clearNotice } = useApp();
  const [codeFor, setCodeFor] = useState<Profile | null>(null);

  const close = () => (activeId == null ? router.replace("/onboarding") : router.canGoBack() ? router.back() : router.replace("/"));

  function use(p: Profile) {
    if (p.personId === activeId) return close();
    const now = switchTo(p.personId);
    if (now) router.dismissTo(routeFor(now));
  }

  function remove(p: Profile) {
    Alert.alert(`Remove ${p.name} from this phone?`, "Their sign-in code and anything saved for them on this phone are deleted. They can sign in again with their code. This does not delete the person from Minchu.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          const wasActive = p.personId === activeId;
          const now = await removeAccount(p.personId);
          if (!wasActive) return;
          if (now) router.dismissTo(routeFor(now));
          else router.replace("/onboarding");
        },
      },
    ]);
  }

  function signOutEverywhere() {
    Alert.alert("Sign out everywhere?", "Every account is removed from this phone, with its sign-in code and saved data. You will need each code to sign in again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out everywhere",
        style: "destructive",
        onPress: async () => {
          await removeAll();
          router.replace("/onboarding");
        },
      },
    ]);
  }

  if (codeFor) {
    return (
      <Screen edges={["top", "bottom"]}>
        <CodeSignIn title={`New code for ${codeFor.name}`} hint="Type the code your Minchu operator gave you, or the one shown in the app where you got a new code." onBack={() => setCodeFor(null)} />
      </Screen>
    );
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <Row style={{ justifyContent: "space-between" }}>
        <T size={22} weight="800" style={{ flex: 1, minWidth: 0 }}>
          Switch account <T size={15} color={C.muted}>ಖಾತೆ ಬದಲಿಸಿ</T>
        </T>
        <Btn size="sm" variant="ghost" title="Done" onPress={close} />
      </Row>

      {notice ? (
        <Card style={{ borderColor: C.bolt, gap: 8 }}>
          <T size={13}>{notice}</T>
          <Btn size="sm" variant="ghost" title="OK" onPress={clearNotice} />
        </Card>
      ) : null}

      <Kicker>On this phone · ಈ ಫೋನ್‌ನಲ್ಲಿ</Kicker>
      {accounts.length === 0 ? (
        <Card>
          <T color={C.muted}>No accounts are saved on this phone yet.</T>
        </Card>
      ) : null}
      {accounts.map((p) => (
        <AccountCard key={p.personId} profile={p} active={p.personId === activeId} onPress={() => use(p)} onEnterCode={() => setCodeFor(p)} onRemove={() => remove(p)} />
      ))}

      <Btn variant="primary" size="lg" title="Add another account · ಇನ್ನೊಂದು ಖಾತೆ" onPress={() => router.push("/onboarding")} />
      <T size={12} color={C.faint}>
        Farmer and volunteer, or a family sharing one phone: add each person once and switch here. It works with no internet.
      </T>

      {activeId != null ? (
        <Btn
          variant="ghost"
          title="Sign out of this account"
          onPress={() => {
            signOut();
            router.replace("/onboarding");
          }}
        />
      ) : null}
      {accounts.length > 0 ? <Btn variant="danger" title="Sign out everywhere" onPress={signOutEverywhere} /> : null}
    </Screen>
  );
}
