import { beforeEach, describe, expect, it } from "vitest";
import { hasStash, type PendingSave, stashCode, takePendingSave } from "./pendingSave";

// A Map-backed localStorage: the tests run in node.
const store = new Map<string, string>();
let full = false;
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw new Error("QuotaExceededError");
    store.set(k, v);
  },
  removeItem: (k: string) => void store.delete(k),
} as Storage;

const program: PendingSave = { codes: { glossa: "ΠΡΟΓΡΑΜΜΑ Α" }, language: "glossa", save: false };
const both: PendingSave = {
  codes: { glossa: "ΠΡΟΓΡΑΜΜΑ Α", pseudocode: "Αλγόριθμος Β" },
  language: "pseudocode",
  save: true,
};

describe("pendingSave", () => {
  beforeEach(() => {
    store.clear();
    full = false;
  });

  it("gives the stashed code back once, both editors'", () => {
    expect(stashCode(both)).toBe(true);
    expect(takePendingSave(Date.now())).toEqual(both);
    expect(takePendingSave(Date.now())).toBeNull();
  });

  it("can give it back and keep it, for a sign-in that hasn't happened yet", () => {
    stashCode(both);
    expect(takePendingSave(Date.now(), undefined, true)).toEqual(both);
    // A reload while still signed out: not again.
    expect(takePendingSave(Date.now(), undefined, true)).toBeNull();
    expect(takePendingSave(Date.now())).toEqual(both);
    expect(takePendingSave(Date.now())).toBeNull();
  });

  it("keeps nothing when there is nothing left to keep, older code included", () => {
    stashCode(program);
    expect(stashCode({ ...program, codes: { glossa: "  \n" } })).toBe(false);
    expect(hasStash()).toBe(false);
  });

  it("says when the browser wouldn't keep it", () => {
    stashCode(program);
    full = true;
    expect(stashCode(both)).toBe(false);
    expect(takePendingSave(Date.now())).toBeNull();
  });

  it("forgets code left for over an hour", () => {
    stashCode(program);
    expect(takePendingSave(Date.now() + 2 * 60 * 60 * 1000)).toBeNull();
    expect(store.size).toBe(0);
  });

  it("keeps for later what isn't taken", () => {
    stashCode(both);
    expect(takePendingSave(Date.now(), () => false)).toBeNull();
    // The one being saved is declined: there is nothing to ask a name for.
    expect(takePendingSave(Date.now(), (language) => language === "glossa")).toEqual({
      codes: { glossa: "ΠΡΟΓΡΑΜΜΑ Α" },
      language: "pseudocode",
      save: false,
    });
    expect(takePendingSave(Date.now())?.codes).toEqual({ pseudocode: "Αλγόριθμος Β" });
  });

  it("ignores anything malformed", () => {
    store.set("aepp-pending-save", "{");
    expect(takePendingSave(Date.now())).toBeNull();
    store.set("aepp-pending-save", JSON.stringify({ codes: { c: "x" }, language: "c", at: Date.now() }));
    expect(takePendingSave(Date.now())).toBeNull();
    expect(store.size).toBe(0);
  });
});
