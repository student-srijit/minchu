import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { router } from "expo-router";
import { AppState } from "react-native";
import { api, audioUrl, defaultEngineUrl, engineUrl, flushOutbox, hasEngine, setAuth, setEngineUrl, setUnauthorizedHandler, wsUrl, type CellT, type RespondResult, type VillageDetail } from "./api";
import { EMPTY_BOOK, activate, eraseAccount, eraseAll, forgetToken, getToken, loadBook, markNeedsCode, nextUsable, profileFromPerson, rememberToken, saveBook, upsert, usable, without, type Book, type Mode, type Profile } from "./accounts";
import { playUrl, stopAudio } from "./audio";
import { setNet } from "./offline/net";
import { speak } from "./speech";
import { notifyNow, registerPush, setupNotifications } from "./notify";
import { LEVEL_BY_CODE, LEVELS, type Level } from "./theme";

export type { Mode, Profile };

/** What the sign-in and registration replies give us about a person. */
export interface PersonLike {
  id: number;
  name: string;
  role: string;
  village_id: number;
  language?: string;
  village?: string | null;
}

const identityOf = (p: Profile) => ({ mode: p.mode, personId: p.personId, personName: p.name, villageId: p.villageId, language: p.language });

export interface Settings {
  engineUrl: string;
  mode: Mode | null;
  personId: number | null;
  personName: string;
  villageId: number | null;
  language: string;
  /** sign-in token; kept in the keystore, never written to the settings file */
  token: string | null;
}

export interface LiveState {
  connected: boolean;
  t: string | null;
  simMode: "sim" | "live" | null;
  scenario: string | null;
  level: Level;
  alertedLevel: Level;
  eta: number | null;
  alertId: number | null;
  cells: CellT[];
  strikesNearby: number;
  feed: { ts: string; text: string; severity: string }[];
  /** where the numbers come from */
  source: "cloud" | null;
  /** when the data was last confirmed by the cloud (ms) */
  savedAt: number | null;
  /** true while showing the last saved state because the cloud is unreachable */
  stale: boolean;
}

export interface IncomingAlert {
  id: string;
  kind: "alert" | "watch" | "all_clear" | "village";
  level: Level;
  text: string;
  lang: string;
  audioUrl: string | null;
  deliveryId: number | null;
  responded: "safe" | "help" | null;
  reply: string | null;
}

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<void>;
  /** accounts remembered on this phone, and the one in use (null after sign-out) */
  accounts: Profile[];
  activeId: number | null;
  /** remember this person (and their code) on the phone and make them the active account */
  signIn: (person: PersonLike, token: string, villageName?: string) => Promise<Profile>;
  /** use another remembered account; works with no internet. Returns null if it cannot be used (needs a new code) */
  switchTo: (personId: number) => Profile | null;
  /** leave the active account but keep every account saved */
  signOut: () => void;
  /** forget one account on this phone (its code, saved actions and saved answers). Returns the account now active, if any */
  removeAccount: (personId: number) => Promise<Profile | null>;
  /** forget every account on this phone */
  removeAll: () => Promise<void>;
  live: LiveState;
  village: VillageDetail | null;
  refreshVillage: () => void;
  /** alert shown in the full-screen modal (null when dismissed) */
  alert: IncomingAlert | null;
  /** most recent alert, kept after the modal is dismissed so the farmer screen can still answer */
  lastAlert: IncomingAlert | null;
  dismissAlert: () => void;
  syncPending: () => void;
  respond: (digit: "1" | "2") => Promise<void>;
  replay: () => void;
  checkonTick: number;
  /** why the person was signed out (shown on the sign-in screen), or null */
  notice: string | null;
  clearNotice: () => void;
}

const KEY = "minchu.settings.v1";
const LIVE_KEY = "minchu.live.v1:";
const EMPTY_LIVE: LiveState = {
  connected: false,
  t: null,
  simMode: null,
  scenario: null,
  level: "clear",
  alertedLevel: "clear",
  eta: null,
  alertId: null,
  cells: [],
  strikesNearby: 0,
  feed: [],
  source: null,
  savedAt: null,
  stale: false,
};

const AppContext = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppContext);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}

const ALERT_TITLE: Record<string, string> = {
  watch: "🟠 Lightning watch · ಮಿಂಚು ಮುನ್ಸೂಚನೆ",
  warning: "⚡ Lightning warning · ಮಿಂಚು ಎಚ್ಚರಿಕೆ",
  danger: "🔴 Lightning DANGER · ಸಿಡಿಲು ಅಪಾಯ",
  all_clear: "🟢 All clear · ಅಪಾಯ ಕಳೆದಿದೆ",
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>({ engineUrl: defaultEngineUrl(), mode: null, personId: null, personName: "", villageId: null, language: "kn", token: null });
  const [loaded, setLoaded] = useState(false);
  const [accounts, setAccounts] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const bookRef = useRef<Book>(EMPTY_BOOK);
  const [notice, setNotice] = useState<string | null>(null);
  const [live, setLive] = useState<LiveState>(EMPTY_LIVE);
  const [villageState, setVillage] = useState<VillageDetail | null>(null);
  // only expose the detail that matches the selected village (avoids a stale village after switching)
  const village = villageState && villageState.id === settings.villageId ? villageState : null;
  const [lastAlert, setAlert] = useState<IncomingAlert | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const alert = modalOpen ? lastAlert : null;
  const [checkonTick, setCheckonTick] = useState(0);
  const liveRef = useRef<LiveState>(EMPTY_LIVE);
  const dirty = useRef(false);
  const lastAppAlert = useRef(0);
  const villageRef = useRef<VillageDetail | null>(null);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    villageRef.current = village;
  }, [village]);

  // ---------- accounts ----------
  const commit = useCallback((book: Book) => {
    bookRef.current = book;
    setAccounts(book.list);
    setActiveId(book.active);
    void saveBook(book);
  }, []);

  /** Make one account (or nobody) the one the app is showing: network token, saved answers, screens. */
  const applyActive = useCallback((p: Profile | null) => {
    activate(p);
    const base = settingsRef.current;
    const next: Settings = p
      ? { ...base, ...identityOf(p), token: getToken(p.personId) }
      : { ...base, mode: null, personId: null, personName: "", villageId: null, language: "kn", token: null };
    settingsRef.current = next;
    setSettings(next);
    setAlert(null);
    setModalOpen(false);
    stopAudio();
    const { token: _t, ...plain } = next;
    void _t;
    AsyncStorage.setItem(KEY, JSON.stringify(plain)).catch(() => {});
  }, []);

  // ---------- settings + saved accounts ----------
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        const saved = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
        const { book, legacyWithoutCode } = await loadBook();
        // 1.0 / 1.1 installs have a person but no token; the server no longer accepts that, so they sign in again
        if (legacyWithoutCode) setNotice("Minchu now uses a personal sign-in code. Please register again, or sign in with the code your Minchu operator gives you.");
        bookRef.current = book;
        setAccounts(book.list);
        setActiveId(book.active);
        const engine = saved.engineUrl || defaultEngineUrl();
        setEngineUrl(engine);
        let s: Settings = { ...settingsRef.current, engineUrl: engine };
        // the app opens straight into the account that was last in use
        const active = book.list.find((p) => p.personId === book.active) ?? null;
        if (active) s = { ...s, ...identityOf(active), token: getToken(active.personId) };
        activate(active);
        settingsRef.current = s;
        setSettings(s);
      } catch {
        /* first run */
      }
      if (!hasEngine()) setNet({ cloud: "offline" });
      setLoaded(true);
      setupNotifications();
    })();
  }, []);

  const update = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...patch };
      if (patch.engineUrl !== undefined) setEngineUrl(next.engineUrl);
      settingsRef.current = next;
      let saving: Promise<void> | null = null;
      if (patch.token && next.personId) {
        // a new code for the active account (e.g. "Get a new code"): keep it in that account's keystore slot
        saving = rememberToken(next.personId, patch.token);
        setAuth(next.personId, patch.token); // before anything else runs, so the next request is already signed
        setNotice(null);
        const b = bookRef.current;
        if (b.list.some((x) => x.personId === next.personId && x.needsCode)) commit({ ...b, list: b.list.map((x) => (x.personId === next.personId ? { ...x, needsCode: false } : x)) });
      }
      setSettings(next);
      const { token: _t, ...plain } = next;
      void _t;
      await AsyncStorage.setItem(KEY, JSON.stringify(plain));
      if (saving) await saving;
      // keep the saved account card in step with changes to name / language
      const b = bookRef.current;
      const mine = next.personId ? b.list.find((x) => x.personId === next.personId) : null;
      if (mine && (patch.language !== undefined || patch.personName !== undefined) && (mine.language !== next.language || mine.name !== next.personName)) {
        commit({ ...b, list: b.list.map((x) => (x.personId === mine.personId ? { ...x, language: next.language, name: next.personName || x.name } : x)) });
      }
    },
    [commit],
  );

  const signIn = useCallback(
    async (person: PersonLike, token: string, villageName?: string) => {
      const profile = profileFromPerson(person, villageName);
      await rememberToken(profile.personId, token);
      commit(upsert(bookRef.current, profile));
      setNotice(null);
      applyActive(profile);
      return profile;
    },
    [commit, applyActive],
  );

  const switchTo = useCallback(
    (personId: number) => {
      const b = bookRef.current;
      const p = b.list.find((x) => x.personId === personId);
      if (!p || !usable(p)) return null;
      commit({ ...b, active: personId });
      applyActive(p);
      void flushOutbox();
      return p;
    },
    [commit, applyActive],
  );

  const signOut = useCallback(() => {
    commit({ ...bookRef.current, active: null });
    applyActive(null);
  }, [commit, applyActive]);

  const removeAccount = useCallback(
    async (personId: number) => {
      await eraseAccount(personId);
      let b = without(bookRef.current, personId);
      const wasActive = bookRef.current.active === personId;
      let now: Profile | null = null;
      if (wasActive) {
        now = nextUsable(b);
        b = { ...b, active: now ? now.personId : null };
      }
      commit(b);
      if (wasActive) applyActive(now);
      return now;
    },
    [commit, applyActive],
  );

  const removeAll = useCallback(async () => {
    await eraseAll(bookRef.current);
    commit(EMPTY_BOOK);
    applyActive(null);
  }, [commit, applyActive]);

  // the server rejected an account's code (rotated, or the person was removed): keep the account on the phone,
  // mark it "needs a new code", and if it was the one in use, take the person to the accounts screen to fix it
  useEffect(() => {
    setUnauthorizedHandler((used, owner) => {
      if (owner == null || getToken(owner) !== used) return; // a late reply for a code that is already gone
      const who = bookRef.current.list.find((x) => x.personId === owner);
      const wasActive = bookRef.current.active === owner;
      void forgetToken(owner);
      commit(markNeedsCode(bookRef.current, owner));
      if (wasActive) {
        applyActive(null);
        setNotice(`${who?.name ? who.name + "'s" : "This account's"} sign-in code is no longer valid. Enter the new code, or remove the account.`);
        router.replace("/accounts");
      }
    });
    return () => setUnauthorizedHandler(null);
  }, [commit, applyActive]);

  // ---------- village detail ----------
  const refreshVillage = useCallback(() => {
    const vid = settingsRef.current.villageId;
    if (!vid) return;
    api
      .get<VillageDetail>(`/api/villages/${vid}`)
      .then(setVillage)
      .catch(() => {});
  }, []);
  useEffect(() => {
    refreshVillage();
  }, [settings.villageId, settings.engineUrl, refreshVillage]);

  // ---------- push token (dev builds only) ----------
  useEffect(() => {
    if (settings.personId && settings.token) registerPush(settings.personId);
  }, [settings.personId, settings.token]);

  // ---------- alerts ----------
  const raise = useCallback((a: Omit<IncomingAlert, "id" | "responded" | "reply">) => {
    const meta = LEVELS[a.level] ?? LEVELS.warning;
    setAlert({ ...a, id: `${Date.now()}`, responded: null, reply: null });
    setModalOpen(true);
    const v = villageRef.current;
    notifyNow(ALERT_TITLE[a.level] ?? "Minchu", `${v ? v.name + ": " : ""}${a.text}`.slice(0, 220), { deliveryId: a.deliveryId });
    if (a.level === "danger" || a.level === "warning") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (a.audioUrl) playUrl(a.audioUrl);
    else speak(a.text, a.lang);
    void meta;
  }, []);

  const dismissAlert = useCallback(() => {
    stopAudio();
    setModalOpen(false);
  }, []);

  const replay = useCallback(() => {
    if (lastAlert?.audioUrl) playUrl(lastAlert.audioUrl);
    else if (lastAlert) speak(lastAlert.text, lastAlert.lang);
  }, [lastAlert]);

  /** Recover an unanswered alert for this person (e.g. app opened after the alert went out). */
  const syncPending = useCallback(() => {
    const pid = settingsRef.current.personId;
    if (!pid) return;
    api
      .get<{ deliveries: { id: number; kind: string; status: string; text: string; language: string; audio_url: string | null }[]; village_state: { level: string } | null }>(`/api/people/${pid}`)
      .then((p) => {
        const lvl = p.village_state?.level;
        if (lvl !== "warning" && lvl !== "danger") return;
        const d = p.deliveries.find((x) => x.kind === "alert" && x.status !== "confirmed" && x.status !== "help");
        if (!d) return;
        setAlert((cur) =>
          cur && cur.deliveryId === d.id
            ? cur
            : { id: `sync-${d.id}`, kind: "alert", level: lvl as Level, text: d.text, lang: d.language, audioUrl: audioUrl(d.audio_url), deliveryId: d.id, responded: null, reply: null },
        );
      })
      .catch(() => {});
  }, []);

  const respond = useCallback(
    async (digit: "1" | "2") => {
      const alert = lastAlert;
      if (!alert?.deliveryId) return;
      stopAudio();
      try {
        const res = await api.post<RespondResult>(`/api/deliveries/${alert.deliveryId}/respond`, { digit, via: "app" });
        setAlert((a) => (a ? { ...a, responded: digit === "1" ? "safe" : "help", reply: res.reply } : a));
        if (res.audio_url) playUrl(audioUrl(res.audio_url));
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch {
        setAlert((a) => (a ? { ...a, reply: "Could not reach Minchu. Try again or call your volunteer." } : a));
      }
    },
    [lastAlert],
  );

  // ---------- send actions saved while offline ----------
  useEffect(() => {
    if (!loaded) return;
    void flushOutbox();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") void flushOutbox();
    });
    const t = setInterval(() => void flushOutbox(), 20000);
    return () => {
      sub.remove();
      clearInterval(t);
    };
  }, [loaded]);

  // ---------- websocket ----------
  useEffect(() => {
    if (!loaded || !settings.mode || !settings.villageId) return;
    const vid = settings.villageId;
    const pid = settings.personId;
    const topics = ["dashboard", `village:${vid}`];
    if (pid) topics.push(`app:${pid}`);
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    const patch = (p: Partial<LiveState>) => {
      liveRef.current = { ...liveRef.current, ...p };
      dirty.current = true;
    };

    // ----- cloud: show the last saved state straight away (marked as out of date) until the live connection is up
    AsyncStorage.getItem(LIVE_KEY + vid)
      .then((raw) => {
        if (!raw || closed || liveRef.current.connected) return;
        const o = JSON.parse(raw) as Partial<LiveState> & { savedAt?: number };
        if (!o.savedAt || Date.now() - o.savedAt > 3 * 3600_000) return; // too old to be useful
        patch({ ...o, connected: false, stale: true, source: "cloud" });
      })
      .catch(() => {});
    let lastSave = 0;

    const open = () => {
      if (!hasEngine()) {
        patch({ stale: true });
        return;
      }
      try {
        ws = new WebSocket(wsUrl(topics));
      } catch {
        retry = setTimeout(open, 3000);
        return;
      }
      ws.onopen = () => {
        attempt = 0;
        patch({ connected: true, source: "cloud" });
        setNet({ cloud: "online", lastOk: Date.now() });
        syncPending();
        void flushOutbox();
      };
      ws.onclose = () => {
        patch({ connected: false, stale: true });
        setNet({ cloud: "offline" });
        if (!closed) retry = setTimeout(open, Math.min(15000, 1000 * 2 ** attempt++));
      };
      ws.onerror = () => ws?.close();
      ws.onmessage = (ev) => {
        let m: { type: string; [k: string]: unknown };
        try {
          m = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        switch (m.type) {
          case "snapshot": {
            const levels = (m.levels as [number, number, number | null, number, number | null][]) ?? [];
            const row = levels.find((r) => r[0] === vid);
            const v = villageRef.current;
            let near = 0;
            if (v) {
              for (const s of (m.strikes as { lat: number; lon: number; age_s: number }[]) ?? []) {
                if (s.age_s < 600 && Math.abs(s.lat - v.lat) < 0.15 && Math.abs(s.lon - v.lon) < 0.15) near++;
              }
            }
            const sc = m.scenario as { name?: string } | null;
            patch({
              t: m.t as string,
              simMode: m.mode as "sim" | "live",
              scenario: sc?.name ?? null,
              level: row ? LEVEL_BY_CODE[row[1]] : "clear",
              alertedLevel: row ? LEVEL_BY_CODE[row[3]] : "clear",
              eta: row ? row[2] : null,
              alertId: row ? row[4] : null,
              cells: (m.cells as CellT[]) ?? [],
              strikesNearby: near,
              stale: false,
              savedAt: Date.now(),
              source: "cloud",
            });
            break;
          }
          case "event": {
            const e = m.event as { ts: string; text: string; severity: string; village_id: number | null };
            if (e.village_id === vid) patch({ feed: [{ ts: e.ts, text: e.text, severity: e.severity }, ...liveRef.current.feed].slice(0, 20) });
            break;
          }
          case "app_alert": {
            lastAppAlert.current = Date.now();
            const kind = (m.kind as string) === "all_clear" ? "all_clear" : (m.kind as string) === "watch" ? "watch" : "alert";
            const level = (kind === "alert" ? (m.level as Level) : kind === "watch" ? "watch" : "all_clear") as Level;
            raise({ kind, level, text: m.text as string, lang: (m.lang as string) ?? "kn", audioUrl: audioUrl(m.audio_url as string | null), deliveryId: kind === "alert" ? (m.delivery_id as number) : null });
            break;
          }
          case "village_alert": {
            const level = m.level as Level;
            // app_alert (with voice + buttons) normally follows within a second; fall back to a village-level alert
            if (level === "warning" || level === "danger" || level === "all_clear") {
              setTimeout(() => {
                if (Date.now() - lastAppAlert.current < 5000) return;
                const meta = LEVELS[level];
                raise({ kind: "village", level, text: `${meta.adviceKn}\n${meta.advice}`, lang: "kn", audioUrl: null, deliveryId: null });
              }, 2500);
            }
            setCheckonTick((t) => t + 1);
            break;
          }
          case "checkon":
          case "help":
            setCheckonTick((t) => t + 1);
            break;
          case "reset":
            patch({ ...EMPTY_LIVE, connected: true });
            setCheckonTick((t) => t + 1);
            break;
        }
      };
    };
    open();
    const flush = setInterval(() => {
      if (dirty.current) {
        dirty.current = false;
        setLive(liveRef.current);
      }
      const l = liveRef.current;
      if (l.connected && l.savedAt && Date.now() - lastSave > 8000) {
        lastSave = Date.now();
        const keep = { level: l.level, alertedLevel: l.alertedLevel, eta: l.eta, alertId: l.alertId, cells: l.cells, simMode: l.simMode, scenario: l.scenario, t: l.t, savedAt: l.savedAt };
        AsyncStorage.setItem(LIVE_KEY + vid, JSON.stringify(keep)).catch(() => {});
      }
    }, 1200);
    return () => {
      closed = true;
      clearInterval(flush);
      if (retry) clearTimeout(retry);
      ws?.close();
      liveRef.current = EMPTY_LIVE;
      setLive(EMPTY_LIVE);
    };
  }, [loaded, settings.mode, settings.villageId, settings.personId, settings.token, settings.engineUrl, settings.language, raise, syncPending]);

  const value = useMemo<Ctx>(
    () => ({ settings, loaded, update, accounts, activeId, signIn, switchTo, signOut, removeAccount, removeAll, live, village, refreshVillage, alert, lastAlert, dismissAlert, syncPending, respond, replay, checkonTick, notice, clearNotice: () => setNotice(null) }),
    [settings, loaded, update, accounts, activeId, signIn, switchTo, signOut, removeAccount, removeAll, live, village, refreshVillage, alert, lastAlert, dismissAlert, syncPending, respond, replay, checkonTick, notice],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function currentEngine() {
  return engineUrl();
}
