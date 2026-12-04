import { router } from "expo-router";
import { useState } from "react";
import { Btn, Card, Field, Kicker, T } from "@/components/ui";
import { api, ensureAppChannel, type Person } from "@/lib/api";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

/**
 * Sign in on this phone with a code from a registration (or one the operator issued). The account is
 * remembered, so next time it is one tap in the account list.
 */
export default function CodeSignIn({ onBack, title = "Sign in with your code · ಕೋಡ್ ನಮೂದಿಸಿ", hint }: { onBack: () => void; title?: string; hint?: string }) {
  const { signIn } = useApp();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    const token = code.trim();
    if (!token) return setErr("Enter your sign-in code");
    setBusy(true);
    setErr("");
    try {
      const p = await api.post<Person>("/api/auth/login", { token });
      const profile = await signIn(p, token, p.village);
      await ensureAppChannel(p);
      router.replace(profile.mode === "mitra" ? "/home" : "/farmer");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <Kicker>{title}</Kicker>
      <Field value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} placeholder="e.g. 123.AbCd…" />
      <T size={12} color={C.faint}>
        {hint ?? "The code you were shown when you registered. Lost it? Ask your Minchu operator for a new one."}
      </T>
      {err ? (
        <T color="#ff8a8b" size={12}>
          {err}
        </T>
      ) : null}
      <Btn variant="primary" size="lg" title="Sign in · ಸೈನ್ ಇನ್" loading={busy} onPress={submit} />
      <Btn variant="ghost" title="Back" onPress={onBack} />
    </Card>
  );
}
