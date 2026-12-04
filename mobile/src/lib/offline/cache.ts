import AsyncStorage from "@react-native-async-storage/async-storage";

const PREFIX = "minchu.cache.v1:";
const OUTBOX = "minchu.outbox.v1";

/**
 * Answers that are about one person (their record, their check-on list, their reports) are saved
 * per account, so switching accounts on a shared phone never shows one person's data to another.
 * Village information is public and shared.
 */
const PERSONAL = /^\/api\/(people|checkon|reports|auth|me|households|dependants|field-notes|ops)/;

let owner: number | null = null;

/** The account whose saved answers are in use (set when the active account changes). */
export function setCacheOwner(personId: number | null) {
  owner = personId;
}

const slot = (key: string) => (PERSONAL.test(key) ? `u${owner ?? "anon"}:${key}` : key);

/** Remember the last good response of a GET so screens still work offline. */
export async function cachePut(key: string, value: unknown) {
  try {
    await AsyncStorage.setItem(PREFIX + slot(key), JSON.stringify({ at: Date.now(), value }));
  } catch {
    /* storage full or unavailable: caching is best effort */
  }
}

export async function cacheGet<T>(key: string): Promise<{ at: number; value: T } | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + slot(key));
    return raw ? (JSON.parse(raw) as { at: number; value: T }) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- outbox

export interface QueuedReq {
  id: string;
  method: string;
  path: string;
  body: unknown;
  at: number;
  /** the account that created it: it is sent with THAT account's sign-in code, never another's */
  owner: number | null;
}

let mem: QueuedReq[] | null = null;
/** serialises outbox changes so two quick taps cannot overwrite each other */
let chain: Promise<unknown> = Promise.resolve();

async function load(): Promise<QueuedReq[]> {
  if (mem) return mem;
  try {
    const raw = await AsyncStorage.getItem(OUTBOX);
    mem = raw ? (JSON.parse(raw) as QueuedReq[]).map((q) => ({ ...q, owner: q.owner ?? null })) : [];
  } catch {
    mem = [];
  }
  return mem;
}

async function save() {
  try {
    await AsyncStorage.setItem(OUTBOX, JSON.stringify(mem ?? []));
  } catch {
    /* kept in memory for this session */
  }
}

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

export const outboxList = () => exclusive(async () => [...(await load())]);

export const outboxAdd = (req: Omit<QueuedReq, "id" | "at">) =>
  exclusive(async () => {
    const list = await load();
    const item: QueuedReq = { ...req, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now() };
    list.push(item);
    if (list.length > 200) list.splice(0, list.length - 200);
    await save();
    return list.length;
  });

export const outboxRemove = (id: string) =>
  exclusive(async () => {
    const list = await load();
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list.splice(i, 1);
    await save();
    return list.length;
  });

/** App 1.2 had one account and its saved actions carried no owner: they belong to that account. */
export const adoptOrphanedOutbox = (personId: number) =>
  exclusive(async () => {
    const list = await load();
    let n = 0;
    for (const q of list) {
      if (q.owner == null) {
        q.owner = personId;
        n++;
      }
    }
    if (n) await save();
    return n;
  });

/**
 * Forget what belongs to one account: its saved actions and its saved answers (used by "Remove from this
 * phone"). With no argument, forget every account's (used by "Sign out everywhere").
 */
export const clearPersonalData = (personId?: number) =>
  exclusive(async () => {
    const list = await load();
    mem = personId === undefined ? [] : list.filter((q) => q.owner !== personId);
    await save();
    try {
      const keys = await AsyncStorage.getAllKeys();
      const mine = keys.filter((k) => (personId === undefined ? k.startsWith(PREFIX + "u") : k.startsWith(`${PREFIX}u${personId}:`)));
      if (mine.length) await AsyncStorage.multiRemove(mine);
    } catch {
      /* best effort */
    }
  });

/** 1.2 saved personal answers under shared keys; nobody can tell whose they are, so they go. */
export const purgeLegacyPersonalCache = () =>
  exclusive(async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const old = keys.filter((k) => k.startsWith(PREFIX) && PERSONAL.test(k.slice(PREFIX.length)));
      if (old.length) await AsyncStorage.multiRemove(old);
    } catch {
      /* best effort */
    }
  });
