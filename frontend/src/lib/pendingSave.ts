// Code saved nowhere, kept in this browser (localStorage) while the student signs in or
// pays for Diamond: the login page (and a magic link's new tab) and Stripe leave the IDE,
// which would otherwise lose it. The IDE takes it back once, then forgets it.
import type { Language } from "@/lib/glossa/types";

const KEY = "aepp-pending-save";
// A sign-in takes minutes; older code was left behind on purpose.
const MAX_AGE_MS = 60 * 60 * 1000;
const LANGUAGES: Language[] = ["glossa", "pseudocode"];

export type PendingSave = {
  /** Each editor's code, where there is any. */
  codes: Partial<Record<Language, string>>;
  /** The editor that was on screen. */
  language: Language;
  /** They were saving its code: the IDE then asks its name. */
  save: boolean;
};

/**
 * Keeps `pending` in place of what was there; with no code in it, nothing stays. False
 * if it isn't kept: nothing to keep, or storage is blocked or full.
 */
export function stashCode(pending: PendingSave): boolean {
  try {
    // First, so a failed write can't leave older code behind.
    localStorage.removeItem(KEY);
    if (!LANGUAGES.some((lang) => pending.codes[lang]?.trim())) return false;
    localStorage.setItem(KEY, JSON.stringify({ ...pending, at: Date.now() }));
    return true;
  } catch {
    return false; // the code stays only in the open page
  }
}

/** Whether there is stashed code: another tab may have taken it. */
export function hasStash(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * The stashed code that `accept` takes, which removes it; null if there is none, it is
 * stale (also removed), or `accept` takes nothing. What it declines stays for the next
 * visit. With `keep` (still signed out) all of it stays for the sign-in, but is given
 * back only once: a reload doesn't bring back code the student has since cleared.
 */
export function takePendingSave(
  now: number,
  accept: (language: Language, code: string) => boolean = () => true,
  keep = false,
): PendingSave | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const { codes, language, save, at, shown } = JSON.parse(raw);
    const stashed = LANGUAGES.filter((l) => typeof codes?.[l] === "string" && codes[l].trim() !== "");
    const fresh = typeof at === "number" && now - at < MAX_AGE_MS;
    if (!fresh || stashed.length === 0 || !LANGUAGES.includes(language)) {
      localStorage.removeItem(KEY);
      return null;
    }
    if (keep && shown) return null;
    const pick = (langs: Language[]) => Object.fromEntries(langs.map((l) => [l, codes[l]]));
    const taken = stashed.filter((l) => accept(l, codes[l]));
    if (taken.length === 0) return null;
    const left = stashed.filter((l) => !taken.includes(l));
    if (keep) localStorage.setItem(KEY, JSON.stringify({ codes, language, save, at, shown: true }));
    else if (left.length > 0) {
      localStorage.setItem(KEY, JSON.stringify({ codes: pick(left), language, save, at }));
    } else localStorage.removeItem(KEY);
    return { codes: pick(taken), language, save: save === true && taken.includes(language) };
  } catch {
    try {
      localStorage.removeItem(KEY); // malformed
    } catch {
      // storage blocked
    }
    return null;
  }
}
