import AsyncStorage from "@react-native-async-storage/async-storage";
import { setAuth, setTokenLookup } from "./api";
import { adoptOrphanedOutbox, clearPersonalData, purgeLegacyPersonalCache, setCacheOwner } from "./offline/cache";
import { bundledVillage } from "./offline/bundled";
import { clearLegacyToken, clearToken, loadLegacyToken, loadToken, saveToken } from "./session";

/**
 * Saved accounts. A phone can remember several people (a farmer and a volunteer, or a family sharing one
 * phone) and switch between them without typing a code again.
 *
 *  - The list of accounts (name, role, village...) is plain data in the app's storage: nothing secret.
 *  - Each account's sign-in token lives in the keystore under its own key (see session.ts).
 *  - Saved actions and saved answers are tied to the account that made them (see offline/cache.ts).
 *
 * Everything here is plain TypeScript (no React), so it can be tested on its own.
 */

export type Mode = "mitra" | "farmer";

export interface Profile {
  personId: number;
  name: string;
  mode: Mode;
  villageId: number;
  villageName: string;
  language: string;
  /** the server refused this account's code (rotated or deleted): it must be re-entered or the account removed */
  needsCode: boolean;
  addedAt: number;
}

export interface Book {
  /** the account in use, or null after "Sign out" (the accounts stay saved) */
  active: number | null;
  list: Profile[];
}

export const EMPTY_BOOK: Book = { active: null, list: [] };

const BOOK_KEY = "minchu.profiles.v1";
const SETTINGS_KEY = "minchu.settings.v1";

// ---------------------------------------------------------------- tokens (kept in memory, mirrored to the keystore)

const tokens = new Map<number, string>();
setTokenLookup((id) => tokens.get(id) ?? null);

export const getToken = (personId: number): string | null => tokens.get(personId) ?? null;

export async function rememberToken(personId: number, token: string) {
  tokens.set(personId, token);
  await saveToken(personId, token);
}

export async function forgetToken(personId: number) {
  tokens.delete(personId);
  await clearToken(personId);
}

// ---------------------------------------------------------------- pure helpers

export const modeOf = (role: string): Mode => (role === "volunteer" || role === "officer" ? "mitra" : "farmer");

export function profileFromPerson(p: { id: number; name: string; role: string; village_id: number; language?: string; village?: string | null }, villageName?: string): Profile {
  return {
    personId: p.id,
    name: p.name,
    mode: modeOf(p.role),
    villageId: p.village_id,
    villageName: villageName || p.village || bundledVillage(p.village_id)?.name || "",
    language: p.language || "kn",
    needsCode: false,
    addedAt: Date.now(),
  };
}

/** Add or refresh an account and make it the active one. Re-entering a code clears "needs a new code". */
export function upsert(book: Book, profile: Profile): Book {
  const old = book.list.find((p) => p.personId === profile.personId);
  const merged: Profile = { ...profile, needsCode: false, addedAt: old?.addedAt ?? profile.addedAt };
  const list = old ? book.list.map((p) => (p.personId === profile.personId ? merged : p)) : [...book.list, merged];
  return { active: profile.personId, list };
}

export function without(book: Book, personId: number): Book {
  return { active: book.active === personId ? null : book.active, list: book.list.filter((p) => p.personId !== personId) };
}

export function markNeedsCode(book: Book, personId: number): Book {
  return { active: book.active === personId ? null : book.active, list: book.list.map((p) => (p.personId === personId ? { ...p, needsCode: true } : p)) };
}

/** An account that can be used right now (it has a working code). */
export const usable = (p: Profile) => !p.needsCode && !!tokens.get(p.personId);

// ---------------------------------------------------------------- persistence

export async function saveBook(book: Book) {
  try {
    await AsyncStorage.setItem(BOOK_KEY, JSON.stringify(book));
  } catch {
    /* storage unavailable: the accounts stay in memory for this session */
  }
}

export interface Loaded {
  book: Book;
  /** a 1.0/1.1 install that had a person but no sign-in code: it has to sign in again */
  legacyWithoutCode: boolean;
}

/**
 * Read the saved accounts, loading each one's token from the keystore. The first time this version runs
 * on a phone that has the single account of app 1.2, that account is carried over (nobody is signed out).
 */
export async function loadBook(): Promise<Loaded> {
  let book: Book | null = null;
  let legacyWithoutCode = false;
  try {
    const raw = await AsyncStorage.getItem(BOOK_KEY);
    if (raw) {
      const o = JSON.parse(raw) as Partial<Book>;
      const list = Array.isArray(o.list) ? o.list.filter((p) => p && typeof p.personId === "number") : [];
      book = { active: typeof o.active === "number" && list.some((p) => p.personId === o.active) ? o.active : null, list };
    }
  } catch {
    book = null;
  }

  if (!book) {
    book = { active: null, list: [] };
    try {
      const raw = await AsyncStorage.getItem(SETTINGS_KEY);
      const saved = raw ? (JSON.parse(raw) as { personId?: number | null; personName?: string; mode?: Mode | null; villageId?: number | null; language?: string; demo?: boolean }) : null;
      if (saved && !saved.demo && saved.personId && saved.mode && saved.villageId) {
        const token = await loadLegacyToken();
        if (token) {
          await saveToken(saved.personId, token);
          await clearLegacyToken();
          await adoptOrphanedOutbox(saved.personId);
          book = {
            active: saved.personId,
            list: [{ personId: saved.personId, name: saved.personName || "", mode: saved.mode, villageId: saved.villageId, villageName: bundledVillage(saved.villageId)?.name ?? "", language: saved.language || "kn", needsCode: false, addedAt: Date.now() }],
          };
        } else if (!saved.demo) {
          legacyWithoutCode = true; // 1.0 / 1.1: a person but no code; the server no longer accepts that
        }
      }
    } catch {
      /* first run */
    }
    await purgeLegacyPersonalCache(); // saved answers from before accounts cannot be told apart by person
    await saveBook(book);
  }

  let out: Book = book ?? { active: null, list: [] };
  for (const p of out.list) {
    const t = await loadToken(p.personId);
    if (t) tokens.set(p.personId, t);
    else p.needsCode = true; // the code is gone (cleared app data, new keystore): ask for it again
  }
  if (out.active != null && !out.list.find((p) => p.personId === out.active && !p.needsCode)) out = { ...out, active: null };
  return { book: out, legacyWithoutCode };
}

// ---------------------------------------------------------------- side effects

/** Point the network layer and the saved answers at one account (or at nobody). */
export function activate(p: Profile | null) {
  setAuth(p ? p.personId : null, p ? getToken(p.personId) : null);
  setCacheOwner(p ? p.personId : null);
}

/** "Remove from this phone": forget one account's code, saved actions and saved answers. */
export async function eraseAccount(personId: number) {
  await forgetToken(personId);
  await clearPersonalData(personId);
}

/** "Sign out everywhere": forget every account. */
export async function eraseAll(book: Book) {
  const ids = new Set<number>([...book.list.map((p) => p.personId), ...tokens.keys()]);
  for (const id of ids) await forgetToken(id);
  await clearPersonalData();
}

/** The account to fall back to when another one goes away. */
export const nextUsable = (book: Book): Profile | null => book.list.find(usable) ?? null;
