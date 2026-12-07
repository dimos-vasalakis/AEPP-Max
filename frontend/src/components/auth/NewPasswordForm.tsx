"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { MIN_PASSWORD, newPasswordError } from "@/lib/authMessages";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/config";
import { useUser } from "@/lib/supabase/useUser";

const FIELD =
  "w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent";

/**
 * Sets the signed-in student's password (`updateUser`): where a «Ξέχασες τον κωδικό;»
 * link lands (the callback has already signed them in), and Ρυθμίσεις' «Κωδικός» link,
 * for accounts made with a link or Google that want one too. Signed out (an expired
 * link), it points back to the reset form.
 */
export function NewPasswordForm() {
  const params = useSearchParams();
  const user = useUser();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const next = safeNext(params.get("next")) ?? "/editor";
  // Straight from Εγγραφή's confirmation link: the account exists, the password is optional.
  const signup = params.get("signup") === "1";

  async function save(e: FormEvent) {
    e.preventDefault();
    if (password !== repeat) {
      setState("error");
      setProblem("Οι δύο κωδικοί δεν είναι ίδιοι.");
      return;
    }
    setState("saving");
    setProblem(null);
    const { error } = await createClient().auth.updateUser({ password });
    if (error) {
      setState("error");
      setProblem(newPasswordError(error));
      return;
    }
    setState("saved");
  }

  return (
    <div className="w-full max-w-sm rounded-xl border border-border bg-panel p-6">
      <Link href="/" className="mb-6 flex items-center gap-2">
        <Image src="/logo-cloud.png" alt="" width={32} height={32} />
        <span className="font-semibold">AEPP Max</span>
      </Link>
      <h1 className="mb-1 text-lg font-semibold">{signup ? "Βάλε κωδικό" : "Νέος κωδικός"}</h1>

      {!supabaseConfigured || user === null ? (
        <p className="mt-4 text-sm">
          Για νέο κωδικό χρειάζεσαι σύνδεσμο στο email σου.{" "}
          <Link href="/login?mode=reset" className="text-accent hover:underline">
            Ζήτησέ τον εδώ
          </Link>
          .
        </p>
      ) : user === undefined ? (
        <p className="mt-4 text-sm text-muted">Φόρτωση…</p>
      ) : state === "saved" ? (
        <>
          <p className="mt-4 text-sm">
            Ο κωδικός σου αποθηκεύτηκε. Από εδώ και πέρα μπαίνεις με το email σου και αυτόν.
          </p>
          <Link
            href={next}
            className="btn-primary mt-4 block w-full rounded-md bg-accent px-3 py-2 text-center text-sm font-medium text-on-accent"
          >
            Συνέχεια
          </Link>
        </>
      ) : (
        <>
          <p className="mb-6 text-sm text-muted">
            {signup &&
              "Ο λογαριασμός σου είναι έτοιμος. Με κωδικό μπαίνεις με email και κωδικό, χωρίς σύνδεσμο. "}
            Για τον λογαριασμό <strong className="text-text">{user.email}</strong>.
          </p>
          <form onSubmit={save} className="space-y-3">
            {/* Lets password managers save the new password under the right account. */}
            <input type="email" hidden readOnly autoComplete="username" value={user.email ?? ""} />
            <input
              aria-label="Νέος κωδικός"
              type="password"
              required
              minLength={MIN_PASSWORD}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={`Νέος κωδικός (τουλάχιστον ${MIN_PASSWORD} χαρακτήρες)`}
              className={FIELD}
            />
            <input
              aria-label="Ξανά ο νέος κωδικός"
              type="password"
              required
              minLength={MIN_PASSWORD}
              autoComplete="new-password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              placeholder="Ξανά ο νέος κωδικός"
              className={FIELD}
            />
            <button
              type="submit"
              disabled={state === "saving"}
              className="btn-primary w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-on-accent disabled:opacity-60"
            >
              Αποθήκευση κωδικού
            </button>
            {state === "error" && problem && <p className="text-sm text-danger">{problem}</p>}
          </form>
          <Link href={next} className="mt-4 inline-block text-xs text-muted hover:underline">
            {signup ? "Συνέχεια χωρίς κωδικό" : "Άκυρο"}
          </Link>
        </>
      )}
    </div>
  );
}
