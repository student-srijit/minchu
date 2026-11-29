import AsyncStorage from "@react-native-async-storage/async-storage";

const PREFIX = "minchu.cache.v1:";
const OUTBOX = "minchu.outbox.v1";

/** Remember the last good response of a GET so screens still work offline. */
export async function cachePut(key: string, value: unknown) {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    /* storage full or unavailable: caching is best effort */
  }
}

export async function cacheGet<T>(key: string): Promise<{ at: number; value: T } | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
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
}

let mem: QueuedReq[] | null = null;
/** serialises outbox changes so two quick taps cannot overwrite each other */
let chain: Promise<unknown> = Promise.resolve();

async function load(): Promise<QueuedReq[]> {
  if (mem) return mem;
  try {
    const raw = await AsyncStorage.getItem(OUTBOX);
    mem = raw ? (JSON.parse(raw) as QueuedReq[]) : [];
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

/** On sign-out: drop the saved actions and the saved answers that belong to the person who was signed in. */
export const clearPersonalData = () =>
  exclusive(async () => {
    mem = [];
    await save();
    try {
      const keys = await AsyncStorage.getAllKeys();
      const mine = keys.filter((k) => /^minchu\.cache\.v1:\/api\/(people|checkon|reports|auth)/.test(k));
      if (mine.length) await AsyncStorage.multiRemove(mine);
    } catch {
      /* best effort */
    }
  });
