"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BellRing, Check, Download, LogOut, MapPin, ShieldAlert, TriangleAlert } from "lucide-react";
import { ENGINE_URL } from "@/lib/api";
import { useHydrated, useLocalString, writeLocal } from "@/lib/localStore";
import {
  WEB_PERSON_KEY,
  blocker,
  deniedHint,
  detectEnv,
  parseWebPerson,
  pushApi,
  sameKey,
  subscriptionBody,
  urlBase64ToUint8Array,
  type PushEnv,
  type WebPerson,
} from "@/lib/webpush";
import type { SavedVillage } from "@/lib/forecast";
import CodeReveal from "@/components/CodeReveal";
import VillageSearch from "@/components/VillageSearch";
import WhereAmI from "@/components/WhereAmI";
import type { Fix } from "@/lib/geo";
import { Button, Panel, Pill } from "@/components/ui";

const LANGS = [
  { key: "kn", label: "ಕನ್ನಡ" },
  { key: "hi", label: "हिंदी" },
  { key: "te", label: "తెలుగు" },
  { key: "en", label: "English" },
];

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

type Msg = { tone: "good" | "bad" | "info"; text: string } | null;

function MessageLine({ msg }: { msg: Msg }) {
  if (!msg) return null;
  const color = msg.tone === "good" ? "text-good" : msg.tone === "bad" ? "text-danger" : "text-muted";
  return (
    <p role="status" aria-live="polite" className={`mt-3 text-sm ${color}`}>
      {msg.text}
    </p>
  );
}

export default function AlertsPage() {
  const ready = useHydrated();
  const raw = useLocalString(WEB_PERSON_KEY);
  const person = useMemo(() => parseWebPerson(raw), [raw]);
  const [env, setEnv] = useState<PushEnv | null>(null);
  const [newCode, setNewCode] = useState<{ name: string; token: string } | null>(null);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [serverOff, setServerOff] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const installRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);

  // registration form
  const [name, setName] = useState("");
  const [village, setVillage] = useState<SavedVillage | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [other, setOther] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [lang, setLang] = useState("kn");
  const [code, setCode] = useState("");
  const [haveCode, setHaveCode] = useState(false);

  const block = env ? blocker(env) : null;

  // what this browser can do (only known in the browser), the service worker, and the install prompt
  useEffect(() => {
    const e = detectEnv(window as unknown as Parameters<typeof detectEnv>[0]);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capabilities are only known after hydration
    setEnv(e);
    if (e.secure && e.serviceWorker) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }
    const onPrompt = (ev: Event) => {
      ev.preventDefault();
      installRef.current = ev as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const signOut = useCallback((text?: string) => {
    writeLocal(WEB_PERSON_KEY, null);
    setSubscribed(null);
    setNewCode(null);
    if (text) setMsg({ tone: "bad", text });
  }, []);

  // is this browser already subscribed, and does the server agree? Also re-send the subscription quietly:
  // the browser may have rotated it, and the server ignores a repeat.
  useEffect(() => {
    if (!person || !env || block) return;
    let alive = true;
    (async () => {
      const st = await pushApi<{ subscribed: boolean }>(ENGINE_URL, "/api/webpush/status", { token: person.token });
      if (!alive) return;
      if (st.status === 401) return signOut("Your sign-in code was not accepted any more (the server may have been reset). Please register again or enter your code.");
      if (!st.ok) return;
      setSubscribed(st.data?.subscribed ?? false);
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === "granted") {
          await pushApi(ENGINE_URL, "/api/webpush/subscribe", { method: "POST", token: person.token, body: subscriptionBody(sub, navigator.userAgent) });
          if (alive) setSubscribed(true);
        }
      } catch {
        /* the status line above is still right */
      }
    })();
    return () => {
      alive = false;
    };
  }, [person, env, block, signOut]);

  async function register() {
    if (!name.trim() || !village) return setMsg({ tone: "bad", text: "Enter your name and pick your village." });
    if (blocked) return setMsg({ tone: "bad", text: blocked });
    setBusy("register");
    setMsg(null);
    const r = await pushApi<{ id: number; token: string; name: string }>(ENGINE_URL, "/api/people", {
      method: "POST",
      body: { name: name.trim(), village_id: village.id, ...(fix ? { lat: fix.lat, lon: fix.lon } : {}), language: lang, role: "farmer", channels: ["webpush"] },
    });
    setBusy("");
    if (!r.ok || !r.data) return setMsg({ tone: "bad", text: r.status === 429 ? "Too many registrations from this connection just now. Please try again in a while." : r.detail || "Could not register." });
    writeLocal(WEB_PERSON_KEY, JSON.stringify({ id: r.data.id, token: r.data.token, name: r.data.name, villageId: village.id, villageName: village.name, language: lang } satisfies WebPerson));
    setNewCode({ name: r.data.name, token: r.data.token });
  }

  async function signInWithCode() {
    if (!code.trim()) return setMsg({ tone: "bad", text: "Enter your sign-in code." });
    setBusy("login");
    setMsg(null);
    const r = await pushApi<{ id: number; name: string; village_id: number; village?: string; language: string }>(ENGINE_URL, "/api/auth/login", { method: "POST", body: { token: code.trim() } });
    setBusy("");
    if (!r.ok || !r.data) return setMsg({ tone: "bad", text: r.status === 401 ? "That sign-in code is not valid." : r.detail });
    writeLocal(WEB_PERSON_KEY, JSON.stringify({ id: r.data.id, token: code.trim(), name: r.data.name, villageId: r.data.village_id, villageName: r.data.village ?? "", language: r.data.language } satisfies WebPerson));
    setCode("");
    setHaveCode(false);
  }

  async function enable(p: WebPerson) {
    setBusy("enable");
    setMsg(null);
    try {
      const key = await pushApi<{ public_key: string }>(ENGINE_URL, "/api/webpush/key");
      if (key.status === 503) {
        setServerOff(true);
        return setMsg({ tone: "bad", text: "Browser alerts are not switched on for this server yet." });
      }
      if (!key.ok || !key.data) return setMsg({ tone: "bad", text: key.detail });
      const perm = await Notification.requestPermission();
      setEnv((e) => (e ? { ...e, permission: perm === "granted" || perm === "denied" ? perm : "default" } : e));
      if (perm !== "granted") return setMsg({ tone: "bad", text: perm === "denied" && env ? deniedHint(env) : "You did not allow notifications, so no alerts can be shown. You can try again." });
      const appKey = urlBase64ToUint8Array(key.data.public_key);
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub.options.applicationServerKey, appKey)) {
        await sub.unsubscribe(); // the server's key changed (e.g. it was reset): an old subscription can never work
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
      const r = await pushApi<{ count: number }>(ENGINE_URL, "/api/webpush/subscribe", { method: "POST", token: p.token, body: subscriptionBody(sub, navigator.userAgent) });
      if (r.status === 401) return signOut("Your sign-in code was not accepted. Please register again or enter your code.");
      if (!r.ok) return setMsg({ tone: "bad", text: r.status === 422 ? "This browser's push service is not supported by the server." : r.detail });
      setSubscribed(true);
      setMsg({ tone: "good", text: "Alerts are on for this phone. Send yourself a test to make sure." });
    } catch (e) {
      setMsg({ tone: "bad", text: `Could not turn alerts on: ${e instanceof Error ? e.message : "unknown error"}. Try Chrome on Android, or the Telegram bot.` });
    } finally {
      setBusy("");
    }
  }

  async function test(p: WebPerson) {
    setBusy("test");
    setMsg(null);
    const r = await pushApi<{ sent: number; failed: number }>(ENGINE_URL, "/api/webpush/test", { method: "POST", token: p.token, body: {} });
    setBusy("");
    if (r.status === 429) return setMsg({ tone: "info", text: "You can send three test notifications an hour. Try again later." });
    if (r.status === 401) return signOut("Your sign-in code was not accepted. Please register again or enter your code.");
    if (r.status === 503) return setMsg({ tone: "bad", text: "Browser alerts are not switched on for this server yet." });
    if (!r.ok || !r.data) return setMsg({ tone: "bad", text: r.detail });
    if (r.data.sent > 0) setMsg({ tone: "good", text: "Test sent. A notification labelled TEST should appear within a few seconds. If nothing shows, check that notifications are allowed and the phone is online." });
    else setMsg({ tone: "bad", text: "The server could not deliver the test. Turn alerts off and on again to refresh this phone's connection." });
  }

  async function disable(p: WebPerson) {
    setBusy("disable");
    setMsg(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await pushApi(ENGINE_URL, "/api/webpush/unsubscribe", { method: "POST", token: p.token, body: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setMsg({ tone: "info", text: "Alerts are off on this phone." });
    } catch {
      setMsg({ tone: "bad", text: "Could not turn alerts off. Try again." });
    } finally {
      setBusy("");
    }
  }

  async function install() {
    const ev = installRef.current;
    if (!ev) return;
    await ev.prompt();
    installRef.current = null;
    setCanInstall(false);
  }

  const status: { tone: "good" | "warn" | "neutral"; text: string } =
    subscribed === true && env?.permission === "granted" ? { tone: "good", text: "Alerts are ON for this phone" } : env?.permission === "denied" ? { tone: "warn", text: "Notifications are blocked" } : { tone: "neutral", text: "Alerts are off" };

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-4">
        {ready && block && (
          <div role="alert" className="flex gap-3 rounded-2xl border border-warn/40 bg-warn/5 p-4 text-sm" data-testid="blocker">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden />
            <div>
              <div className="font-semibold">{block.code === "ios-install" ? "Add Minchu to your Home Screen first" : block.code === "insecure" ? "This page is not secure" : "This browser cannot show web alerts"}</div>
              <p className="mt-1 text-muted">{block.text}</p>
            </div>
          </div>
        )}

        {!person ? (
          <Panel kicker="Step 1" title="Tell us where you live">
            {!haveCode ? (
              <div className="space-y-4">
                <label className="block text-sm">
                  <span className="mb-1 block font-semibold">Your name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={80}
                    autoComplete="name"
                    placeholder="e.g. Basamma"
                    className="h-11 w-full rounded-lg border border-line-2 bg-panel-2 px-3 text-base focus:border-bolt focus:outline-none"
                  />
                </label>
                <div>
                  <WhereAmI village={village} onVillage={setVillage} onFix={setFix} confirmOther={other} onConfirmOther={setOther} onBlocked={setBlocked} />
                  <span className="mb-1 mt-3 block text-sm font-semibold">Your village (change it here)</span>
                  {village && (
                    <div className="mb-2 flex items-center gap-2 rounded-xl bg-panel-2 px-3 py-2 text-sm">
                      <MapPin className="size-4 text-bolt" aria-hidden /> <span className="font-semibold">{village.name}</span>
                      {village.name_kn && <span className="font-kn text-muted">· {village.name_kn}</span>}
                      <span className="text-faint">{village.taluk}</span>
                    </div>
                  )}
                  <VillageSearch onPick={(v) => (setVillage(v), setOther(false))} placeholder={village ? "Pick a different village" : "Search your village (English or ಕನ್ನಡ)"} />
                </div>
                <fieldset>
                  <legend className="mb-1 text-sm font-semibold">Language for alerts</legend>
                  <div className="flex flex-wrap gap-2">
                    {LANGS.map((l) => (
                      <button
                        key={l.key}
                        type="button"
                        aria-pressed={lang === l.key}
                        onClick={() => setLang(l.key)}
                        className={`h-11 rounded-lg border px-4 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bolt ${lang === l.key ? "border-bolt bg-bolt/10 text-bolt" : "border-line-2 text-muted hover:bg-panel-3"}`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <Button variant="primary" size="lg" className="w-full" onClick={register} disabled={busy === "register"}>
                  {busy === "register" ? "Registering…" : "Register for alerts"}
                </Button>
                <button type="button" onClick={() => setHaveCode(true)} className="text-sm font-semibold text-bolt hover:underline">
                  I already have a sign-in code
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-sm">
                  <span className="mb-1 block font-semibold">Your sign-in code</span>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="12.xxxxxxxxxxxxxxxx"
                    className="h-11 w-full rounded-lg border border-line-2 bg-panel-2 px-3 font-mono text-sm focus:border-bolt focus:outline-none"
                  />
                </label>
                <Button variant="primary" size="lg" className="w-full" onClick={signInWithCode} disabled={busy === "login"}>
                  {busy === "login" ? "Checking…" : "Sign in"}
                </Button>
                <button type="button" onClick={() => setHaveCode(false)} className="text-sm font-semibold text-bolt hover:underline">
                  Register as a new person instead
                </button>
              </div>
            )}
            <MessageLine msg={msg} />
          </Panel>
        ) : (
          <>
            {newCode && (
              <CodeReveal name={newCode.name || "you"} token={newCode.token} onDone={() => setNewCode(null)} />
            )}
            <Panel
              kicker="Step 2"
              title={
                <span className="inline-flex items-center gap-2">
                  <BellRing className="size-4 text-bolt" aria-hidden /> Alerts on this phone
                </span>
              }
              action={<Pill tone={status.tone === "good" ? "good" : status.tone === "warn" ? "warn" : "neutral"}>{status.text}</Pill>}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-panel-2 px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{person.name || "You"}</div>
                  <div className="text-xs text-faint">{person.villageName ? `${person.villageName} · ` : ""}registered on this phone</div>
                </div>
                <button type="button" onClick={() => signOut()} className="inline-flex items-center gap-1 text-xs font-semibold text-bolt hover:underline">
                  <LogOut className="size-3.5" aria-hidden /> Not you? Sign out
                </button>
              </div>
              <p className="mb-3 rounded-xl border border-bolt/40 bg-bolt/5 px-3 py-2.5 text-sm">
                <span className="font-semibold">Add your family.</span> Children and older relatives, with or without a phone, can be added to your account so Minchu counts them too.{" "}
                <Link href="/household" className="font-semibold text-bolt hover:underline">
                  Add family members
                </Link>
              </p>

              {subscribed ? (
                <div className="space-y-3">
                  <p className="flex items-start gap-2 text-sm text-muted">
                    <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> When lightning is coming near {person.villageName || "your village"} this phone will show an alert, even when this page is closed, with buttons to answer I&apos;m safe or Need help.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" size="lg" onClick={() => test(person)} disabled={busy === "test"}>
                      {busy === "test" ? "Sending…" : "Send me a test notification"}
                    </Button>
                    <Button size="lg" onClick={() => disable(person)} disabled={busy === "disable"}>
                      Turn off alerts on this phone
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted">
                    Press the button, then choose <b>Allow</b> when your phone asks about notifications. Nothing else is installed and nothing is sent until you do.
                  </p>
                  <Button variant="primary" size="lg" className="w-full sm:w-auto" onClick={() => enable(person)} disabled={!!block || busy === "enable" || serverOff}>
                    {busy === "enable" ? "Turning on…" : "Turn on alerts on this phone"}
                  </Button>
                  {serverOff && <p className="text-sm text-danger">Browser alerts are not switched on for this server yet.</p>}
                  {env?.permission === "denied" && <p className="text-sm text-warn">{deniedHint(env)}</p>}
                </div>
              )}
              <MessageLine msg={msg} />
            </Panel>
          </>
        )}

        {canInstall && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4 text-sm">
            <span>Install this site as an app on your Home Screen. It opens faster and alerts are more reliable.</span>
            <Button onClick={install}>
              <Download className="size-4" aria-hidden /> Install Minchu
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <Panel kicker="Honest notes" title="What to expect">
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
            <li>Free. On Android Chrome nothing needs installing: just allow notifications.</li>
            <li>The phone must be online for an alert to arrive. No signal, no alert.</li>
            <li>A practice alert is marked <b>DRILL</b> in its title. Test messages say TEST.</li>
            <li>The two buttons on an alert tell your village volunteer you are safe, or that you need help.</li>
            <li>iPhone: only works after Add to Home Screen (iOS 16.4 or newer).</li>
          </ul>
        </Panel>
        <div className="flex gap-3 rounded-2xl border border-danger/30 bg-danger/5 p-4 text-sm">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
          <p>
            <b>This is not a replacement for the siren or your own eyes and ears.</b> If you see lightning or hear thunder, go inside a strong building or a closed vehicle now. Emergency: 112 or 108.
          </p>
        </div>
        <div className="text-sm text-muted">
          Prefer another way? <Link href="/join" className="font-semibold text-bolt hover:underline">Telegram or the Android app</Link>. Want to plan your day? <Link href="/clock" className="font-semibold text-bolt hover:underline">Field safety clock</Link>.
        </div>
      </div>
    </div>
  );
}
