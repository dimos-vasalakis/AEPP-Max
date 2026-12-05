"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics";
import { ApiError } from "@/lib/api/client";
import { createProgram, type Program, programError, updateProgram } from "@/lib/api/programs";
import type { Language } from "@/lib/glossa/types";
import { hasStash, stashCode } from "@/lib/pendingSave";

/**
 * The saved program an editor holds. `saved` is its code as the server last
 * stored it, so the editor has unsaved changes while its code differs.
 */
export type ProgramFile = {
  id: string;
  title: string;
  saved: string;
  status: "saved" | "saving" | "error";
  /** Why the last save failed. */
  error?: string;
};

type Files = Record<Language, ProgramFile | null>;
type OwnedFiles = { owner: string | null | undefined; epoch: number; files: Files };

const NONE: Files = { glossa: null, pseudocode: null };
/** How long after stashing its code the page may leave without asking: a request, then a redirect. */
const LEAVING_MS = 60_000;

// The account was just deleted: its page goes without a question.
let discarding = false;

/** Reloads without asking about unsaved code: nothing of a deleted account may stay on screen. */
export function reloadDiscarding() {
  discarding = true;
  window.location.reload();
}

/** The code that is in no saved program, which lib/pendingSave.ts can keep while the page is left. */
function neverSaved(files: Files, codes: Record<Language, string>): Partial<Record<Language, string>> {
  const langs = (Object.keys(files) as Language[]).filter(
    (lang) => files[lang] === null && codes[lang].trim() !== "",
  );
  return Object.fromEntries(langs.map((lang) => [lang, codes[lang]]));
}

/** Whether an editor holds code the server doesn't have: new, or a saved program's changes. */
export function hasUnsaved(file: ProgramFile | null, code: string): boolean {
  return file ? code !== file.saved : code.trim() !== "";
}

/** Only a response from the current account may link a newly created program. */
export function linkCreated(
  current: OwnedFiles,
  epoch: number,
  lang: Language,
  program: Program,
  saved: string,
): OwnedFiles {
  if (current.epoch !== epoch) return current;
  return {
    ...current,
    files: {
      ...current.files,
      [lang]: { id: program.id, title: program.title, saved, status: "saved" },
    },
  };
}

/**
 * Which saved program each editor (Πρόγραμμα, Αλγόριθμος) holds, if any, and its
 * saving. Changes are saved only when the student saves (Ctrl/Cmd+S, Αποθήκευση),
 * as students asked. Signing out or into another account unlinks both: their
 * programs aren't this user's.
 */
export function useProgramFiles(
  codes: Record<Language, string>,
  language: Language,
  userId: string | null | undefined,
) {
  const [owned, setOwned] = useState<OwnedFiles>({ owner: userId, epoch: 0, files: NONE });
  const ownerEpoch = useRef(owned.epoch);
  useLayoutEffect(() => {
    ownerEpoch.current = owned.epoch;
  }, [owned.epoch]);
  const files = owned.files;
  const setFiles = useCallback(
    (update: (files: Files) => Files) =>
      setOwned((current) => ({ ...current, files: update(current.files) })),
    [],
  );

  // Adjusted during render, not in an effect: no frame shows another account's file.
  if (userId !== undefined && userId !== owned.owner) {
    setOwned({ owner: userId, epoch: owned.epoch + 1, files: NONE });
  }

  /** Changes `language`'s file, if it is still program `id`. */
  const patch = useCallback(
    (lang: Language, id: string, change: Partial<ProgramFile> | null) =>
      setFiles((all) => {
        const file = all[lang];
        if (file?.id !== id) return all;
        return { ...all, [lang]: change === null ? null : { ...file, ...change } };
      }),
    [setFiles],
  );

  // The save in flight per program and the code it sends, so unsaved() can wait for it,
  // and newer code saved meanwhile, sent once it's done: two requests racing could
  // store the older code last.
  const inflight = useRef(new Map<string, { code: string; request: Promise<string | null> }>());
  const queued = useRef(new Map<string, string>());
  // The code each program's last successful save stored, for unsaved() after waiting.
  const stored = useRef(new Map<string, string>());

  /** Saves `code` into program `id`; resolves to an error message, or null. */
  const save = useCallback(
    function send(lang: Language, id: string, code: string): Promise<string | null> {
      const request = (async () => {
        patch(lang, id, { status: "saving" });
        try {
          await updateProgram(id, { code });
          track("program_saved", { language: lang, first: false });
          stored.current.set(id, code);
          patch(lang, id, { saved: code, status: "saved", error: undefined });
          return null;
        } catch (err) {
          const message = programError(err);
          // Deleted elsewhere: the code stays in the editor, now unsaved.
          if (err instanceof ApiError && err.status === 404) {
            patch(lang, id, null);
            queued.current.delete(id);
          } else patch(lang, id, { status: "error", error: message });
          return message;
        } finally {
          inflight.current.delete(id);
          const next = queued.current.get(id);
          queued.current.delete(id);
          if (next !== undefined) void send(lang, id, next);
        }
      })();
      inflight.current.set(id, { code, request });
      return request;
    },
    [patch],
  );

  const file = files[language];

  // For callers that waited (a program on its way) and hold an older render's functions.
  const latest = useRef({ files, codes });
  useLayoutEffect(() => {
    latest.current = { files, codes };
  }, [files, codes]);

  // Set once the never-saved code is stashed (lib/pendingSave.ts), on the way to sign in or pay.
  const stashed = useRef<{ language: Language; save: boolean; at: number } | null>(null);
  // The student may stay after all (checkout failed, Back from the login page): the stash
  // then follows the code, so what comes back is never something since edited, saved or cleared.
  useEffect(() => {
    if (stashed.current === null) return;
    const { language, save } = stashed.current;
    // Not if it's gone: another tab, signed in, has taken it.
    if (!hasStash() || !stashCode({ codes: neverSaved(files, codes), language, save })) {
      stashed.current = null;
    }
  }, [files, codes]);

  // Leaving with code the server doesn't have yet: the browser asks first, unless it was
  // just stashed. A saved program's changes aren't (they would come back as a new program).
  useEffect(() => {
    const langs = (Object.keys(files) as Language[]).filter((l) => hasUnsaved(files[l], codes[l]));
    if (langs.length === 0) return;
    const changed = langs.some((lang) => files[lang] !== null);
    const onLeave = (e: BeforeUnloadEvent) => {
      const kept = stashed.current !== null && Date.now() - stashed.current.at < LEAVING_MS;
      if (!discarding && (changed || !kept)) e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [files, codes]);

  return {
    /** The current editor's file; null while its code isn't a saved program. */
    file,
    /** Now, not when the caller rendered; so is unsaved(). */
    fileOf: (lang: Language) => latest.current.files[lang],
    /** Before signing in or paying, which leave the page: never-saved code comes back after it. */
    stash(save = false) {
      const kept = stashCode({ codes: neverSaved(files, codes), language, save });
      stashed.current = kept ? { language, save, at: Date.now() } : null;
    },
    /** Saves `lang`'s changes (Ctrl/Cmd+S, Αποθήκευση, «Ξαναδοκίμασε»); one request at a time. */
    flush(lang: Language = language) {
      const target = files[lang];
      if (!target) return;
      const code = codes[lang];
      const pending = inflight.current.get(target.id);
      if (pending) {
        // Back to what is being sent: a queued newer version is no longer wanted.
        if (code !== pending.code) queued.current.set(target.id, code);
        else queued.current.delete(target.id);
      } else if (code !== target.saved) void save(lang, target.id, code);
    },
    /**
     * Before `lang`'s code is replaced: whether it holds changes the server doesn't
     * have (the caller asks before dropping them), once a save in flight is done.
     */
    async unsaved(lang: Language = language): Promise<boolean> {
      const target = latest.current.files[lang];
      if (!target) return false;
      const code = latest.current.codes[lang];
      if (!inflight.current.has(target.id)) return code !== target.saved;
      // A queued save starts as the one in flight ends: wait for the whole chain.
      let failed = false;
      for (let p = inflight.current.get(target.id); p; p = inflight.current.get(target.id)) {
        failed = (await p.request) !== null;
        await Promise.resolve();
      }
      return failed || stored.current.get(target.id) !== code;
    },
    /** Saves the current editor as a new program and links it. Resolves to an error message, or null. */
    async saveAs(title: string): Promise<string | null> {
      const lang = language;
      const sent = codes[lang];
      const epoch = owned.epoch;
      try {
        const program = await createProgram({ title, code: sent, language: lang });
        // The account may have changed while the request was in flight. Keep the
        // response from linking a file that belongs to the previous account.
        if (ownerEpoch.current !== epoch) {
          return "Ο λογαριασμός άλλαξε όσο αποθηκευόταν το πρόγραμμα. Δοκίμασε ξανά.";
        }
        setOwned((current) => linkCreated(current, epoch, lang, program, sent));
        track("program_saved", { language: lang, first: true });
        return null;
      } catch (err) {
        return programError(err);
      }
    },
    /** `program` was just opened into its own editor. */
    link(program: Program) {
      setFiles((all) => ({
        ...all,
        [program.language]: {
          id: program.id,
          title: program.title,
          saved: program.code,
          status: "saved",
        },
      }));
    },
    /** The editor no longer holds a saved program (Κενή σελίδα, Νέο). */
    unlink(lang: Language = language) {
      setFiles((all) => ({ ...all, [lang]: null }));
    },
    /** A program was renamed (here or in «Τα προγράμματά μου»). */
    renamed(id: string, title: string) {
      for (const lang of Object.keys(files) as Language[]) patch(lang, id, { title });
    },
    /** A program was deleted: an editor holding it keeps the code, unsaved. */
    deleted(id: string) {
      for (const lang of Object.keys(files) as Language[]) patch(lang, id, null);
    },
  };
}
