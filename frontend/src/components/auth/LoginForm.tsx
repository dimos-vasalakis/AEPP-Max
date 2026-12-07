"use client";

import type { Provider } from "@supabase/supabase-js";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { track } from "@/lib/analytics";
import {
  GOOGLE_CLIENT_ID,
  iosStandalone,
  loadGoogleIdentity,
  makeNonce,
} from "@/lib/googleIdentity";
import { PASSWORD_PATH, sendError, signInError } from "@/lib/authMessages";
import { authLinkError, safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/client";
import { SUPABASE_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/config";

type Mode = "signin" | "signup" | "reset";
/** With a password, or a link in the email instead (magic link). */
type Method = "password" | "link";

const COPY: Record<
  Mode,
  {
    title: string;
    intro: string;
    submit: string;
    sent: string;
    switchText: string;
    switchLink: string;
    switchTo: Mode;
  }
> = {
  signin: {
    title: "Σύνδεση",
    intro: "Για τον βοηθό και την αποθήκευση προγραμμάτων.",
    submit: "Στείλε μου σύνδεσμο",
    sent: "Σου στείλαμε σύνδεσμο σύνδεσης στο",
    switchText: "Δεν έχεις λογαριασμό;",
    switchLink: "Εγγραφή",
    switchTo: "signup",
  },
  signup: {
    title: "Εγγραφή",
    intro:
      "Για τον βοηθό και την αποθήκευση προγραμμάτων. Κωδικό βάζεις μόλις επιβεβαιώσεις το email σου.",
    submit: "Δημιουργία λογαριασμού",
    sent: "Σου στείλαμε σύνδεσμο επιβεβαίωσης στο",
    switchText: "Έχεις ήδη λογαριασμό;",
    switchLink: "Σύνδεση",
    switchTo: "signin",
  },
  reset: {
    title: "Ξέχασες τον κωδικό;",
    intro: "Γράψε το email σου και θα σου στείλουμε σύνδεσμο για να βάλεις νέο κωδικό.",
    submit: "Στείλε μου σύνδεσμο",
    sent: "Αν υπάρχει λογαριασμός με αυτό το email, σου στείλαμε σύνδεσμο για νέο κωδικό στο",
    switchText: "Τον θυμήθηκες;",
    switchLink: "Σύνδεση",
    switchTo: "signin",
  },
};

function modeOf(value: string | null): Mode {
  return value === "signup" || value === "reset" ? value : "signin";
}

/**
 * Sign-in and sign-up by email and password, by email link, or with Google, and
 * «Ξέχασες τον κωδικό;» (`?mode=reset`), which emails a link to PASSWORD_PATH.
 * Signing in never creates an account (`shouldCreateUser: false`, and signInWithPassword
 * can't); only Εγγραφή does. Google can't make that distinction: the first Google
 * sign-in creates the account. Google is its own button (Google
 * Identity Services, `signInWithIdToken`), so Google's account chooser names our site,
 * not the Supabase project's domain; without NEXT_PUBLIC_GOOGLE_CLIENT_ID, if Google's
 * script can't load, or in the installed app on iOS, it falls back to the OAuth
 * redirect through Supabase.
 */
export function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  // The URL holds the mode, so reload, Back and /login?mode=signup links all agree with the form.
  const mode = modeOf(params.get("mode"));
  const [method, setMethod] = useState<Method>("password");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">(
    params.get("error") ? "error" : "idle",
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [googleButton, setGoogleButton] = useState(GOOGLE_CLIENT_ID !== "");
  const copy = COPY[mode];
  // Only Σύνδεση takes a password: Εγγραφή verifies the email first (see sendLink).
  const usesPassword = mode === "signin" && method === "password";

  // A failed email link comes back with Supabase's reason in the fragment, which
  // the server never sees (e.g. #error_code=otp_expired), or in the query when it
  // was forwarded from another page. Shown until a new send.
  const linkProblem = useSyncExternalStore(
    subscribeHash,
    () => authLinkError(window.location.hash) ?? authLinkError(window.location.search),
    () => null,
  );
  const failed = state === "error" || (state === "idle" && linkProblem !== null);

  function nextPath() {
    return safeNext(params.get("next")) ?? "/editor";
  }

  function callbackUrl(next = nextPath()) {
    return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
  }

  function fail(message: string) {
    setState("error");
    setProblem(message);
  }

  /** The current query without a failed link's error params, plus `changes`. */
  function cleanQuery(changes: Record<string, string> = {}) {
    const query = new URLSearchParams(window.location.search);
    for (const key of ["error", "error_code", "error_description"]) query.delete(key);
    for (const [key, value] of Object.entries(changes)) query.set(key, value);
    const text = query.toString();
    return `${window.location.pathname}${text ? `?${text}` : ""}`;
  }

  function clearLinkError() {
    if (window.location.hash || /[?&]error/.test(window.location.search)) {
      history.replaceState(null, "", cleanQuery());
    }
  }

  /** Back to the page the student came from; the landing page if the login was opened directly. */
  function goBack() {
    if (history.length > 1) router.back();
    else router.push("/");
  }

  function switchMode(next: Mode) {
    setState("idle");
    setProblem(null);
    setPassword("");
    router.replace(cleanQuery({ mode: next }));
  }

  function switchMethod(next: Method) {
    setMethod(next);
    setState("idle");
    setProblem(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    setProblem(null);
    clearLinkError();
    if (mode === "reset") return sendReset();
    if (usesPassword) return signInWithPassword();
    return sendLink();
  }

  /** The new-password page, then back to `next`. */
  function passwordPage(signup: boolean) {
    const query = new URLSearchParams();
    const after = safeNext(params.get("next"));
    if (after) query.set("next", after);
    if (signup) query.set("signup", "1");
    const text = query.toString();
    return text ? `${PASSWORD_PATH}?${text}` : PASSWORD_PATH;
  }

  async function sendLink() {
    const { error } = await createClient().auth.signInWithOtp({
      email,
      options: {
        // A new account picks its password once the email is verified: a password sent
        // with signUp would let anyone attach one to an email they don't own, and it would
        // still work after the owner confirmed (migration 0012 empties such passwords too).
        emailRedirectTo: callbackUrl(mode === "signup" ? passwordPage(true) : undefined),
        shouldCreateUser: mode === "signup",
        // The signup trigger copies full_name into profiles.display_name.
        data: mode === "signup" && name.trim() ? { full_name: name.trim() } : undefined,
      },
    });
    if (error) setProblem(sendError(error, mode));
    else if (mode === "signup") track("signup_started", { method: "email" });
    setState(error ? "error" : "sent");
  }

  async function signInWithPassword() {
    const { error } = await createClient().auth.signInWithPassword({
      email,
      password,
    });
    if (error) return fail(signInError(error));
    // A full load, so the server sees the new session cookie.
    window.location.assign(nextPath());
  }

  /** Emails a link that signs the student in on the new-password page (PASSWORD_PATH). */
  async function sendReset() {
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: callbackUrl(passwordPage(false)),
    });
    if (error) return fail(sendError(error, "reset"));
    setState("sent");
  }

  async function signInWith(provider: Provider) {
    setProblem(null);
    // In the browser signInWithOAuth just navigates away and never reports an error,
    // so a disabled provider would end on Supabase's raw JSON error page. Get the
    // URL without navigating, check the provider is on, then go.
    const { data, error } = await createClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl(), skipBrowserRedirect: true },
    });
    if (error || !data.url) return fail(`Η σύνδεση απέτυχε: ${error?.message ?? "χωρίς σύνδεσμο"}`);
    if (!(await providerEnabled(provider))) {
      return fail("Αυτός ο τρόπος σύνδεσης δεν είναι ενεργός ακόμα. Χρησιμοποίησε το email σου.");
    }
    // OAuth can't tell a sign-up from a sign-in; Εγγραφή is what the student chose.
    if (mode === "signup") track("signup_started", { method: "google" });
    window.location.assign(data.url);
  }

  /** Google's button handed us an ID token: trade it for a Supabase session. */
  async function signInWithGoogleToken(token: string, nonce: string) {
    setState("sending");
    setProblem(null);
    clearLinkError();
    const { error } = await createClient().auth.signInWithIdToken({
      provider: "google",
      token,
      nonce,
    });
    if (error) {
      return fail(
        error.code === "provider_disabled"
          ? "Αυτός ο τρόπος σύνδεσης δεν είναι ενεργός ακόμα. Χρησιμοποίησε το email σου."
          : `Η σύνδεση απέτυχε: ${error.message}`,
      );
    }
    // A full load, so the server sees the new session cookie.
    window.location.assign(nextPath());
  }

  return (
    <div className="w-full max-w-sm rounded-xl border border-border bg-panel p-6">
      <button
        type="button"
        onClick={goBack}
        className="mb-4 text-sm text-muted hover:text-text hover:underline"
      >
        ← Πίσω
      </button>
      <Link href="/" className="mb-6 flex items-center gap-2">
        <Image src="/logo-cloud.png" alt="" width={32} height={32} />
        <span className="font-semibold">AEPP Max</span>
      </Link>
      <h1 className="mb-1 text-lg font-semibold">{copy.title}</h1>
      <p className="mb-6 text-sm text-muted">{copy.intro}</p>

      {!supabaseConfigured ? (
        <p className="text-sm text-warn">
          Η σύνδεση δεν έχει ρυθμιστεί ακόμα (λείπουν τα κλειδιά Supabase στο .env.local).
        </p>
      ) : state === "sent" ? (
        <>
          <p className="text-sm">
            {copy.sent} {email}.{" "}
            {mode !== "reset" && (
              <>
                Άνοιξέ τον <strong>σε αυτόν τον browser</strong>.{" "}
              </>
            )}
            Αν δεν τον βλέπεις, κοίτα και στα ανεπιθύμητα.
          </p>
          <button
            type="button"
            onClick={() => setState("idle")}
            className="mt-3 text-sm text-accent hover:underline"
          >
            Λάθος email ή δεν ήρθε; Στείλε νέο σύνδεσμο
          </button>
        </>
      ) : (
        <>
          {mode !== "reset" && (
            <div className="mb-4 flex justify-center gap-3">
              {googleButton ? (
                <GoogleIdentityButton
                  onToken={signInWithGoogleToken}
                  onClick={() => {
                    if (mode === "signup") track("signup_started", { method: "google" });
                  }}
                  onFailed={() => fail("Η σύνδεση με Google απέτυχε. Δοκίμασε ξανά.")}
                  onUnavailable={() => setGoogleButton(false)}
                />
              ) : (
                <ProviderButton
                  label={`${copy.title} με Google`}
                  onClick={() => signInWith("google")}
                >
                  <GoogleLogo />
                </ProviderButton>
              )}
            </div>
          )}
          {/* «Ξέχασες τον κωδικό;» only emails a link: Google needs no password. */}
          {mode !== "reset" && (
            <div className="mb-3 flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-border" />ή με email
              <span className="h-px flex-1 bg-border" />
            </div>
          )}
          <form onSubmit={submit} className="space-y-3">
            {mode === "signup" && (
              <input
                aria-label="Όνομα"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder="Όνομα (προαιρετικό)"
                className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
              />
            )}
            <input
              aria-label="Email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="onoma@example.com"
              className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
            />
            {usesPassword && (
              <input
                aria-label="Κωδικός"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Κωδικός"
                className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
              />
            )}
            {usesPassword && (
              <div className="-mt-1 text-right">
                <button
                  type="button"
                  onClick={() => switchMode("reset")}
                  className="text-xs text-accent hover:underline"
                >
                  Ξέχασες τον κωδικό;
                </button>
              </div>
            )}
            <button
              type="submit"
              disabled={state === "sending"}
              className="w-full rounded-md btn-primary bg-accent px-3 py-2 text-sm font-medium text-on-accent disabled:opacity-60"
            >
              {usesPassword ? "Σύνδεση" : copy.submit}
            </button>
            {failed && (
              <p className="text-sm text-danger">
                {problem ?? linkProblem ?? "Η σύνδεση απέτυχε. Δοκίμασε ξανά."}
              </p>
            )}
          </form>
          {mode === "signin" && (
            <p className="mt-3 text-center text-xs">
              <button
                type="button"
                onClick={() => switchMethod(usesPassword ? "link" : "password")}
                className="text-accent hover:underline"
              >
                {usesPassword ? "Χωρίς κωδικό: σύνδεσμος στο email" : "Με κωδικό"}
              </button>
            </p>
          )}
          {mode === "signup" && (
            <p className="mt-3 text-xs text-muted">
              Τι κρατάμε και πώς το σβήνεις:{" "}
              <Link href="/privacy" className="text-accent hover:underline">
                Πολιτική απορρήτου
              </Link>
              .
            </p>
          )}
        </>
      )}

      {supabaseConfigured && (
        <p className="mt-6 text-center text-sm text-muted">
          {copy.switchText}{" "}
          <button
            type="button"
            onClick={() => switchMode(copy.switchTo)}
            className="font-medium text-accent hover:underline"
          >
            {copy.switchLink}
          </button>
        </p>
      )}
    </div>
  );
}

/**
 * Whether Supabase has this OAuth provider turned on (GET /auth/v1/settings, public
 * with the publishable key). If the check itself fails, let the redirect try.
 */
async function providerEnabled(provider: Provider): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_KEY },
    });
    if (!res.ok) return true;
    const settings: { external?: Record<string, boolean> } = await res.json();
    return settings.external?.[provider] !== false;
  } catch {
    return true;
  }
}

/**
 * Google's own sign-in button (an iframe from accounts.google.com, logo only), which
 * opens Google's account chooser in a popup on our origin. `onUnavailable` when it
 * can't work here, so the form shows the redirect button instead.
 */
function GoogleIdentityButton({
  onToken,
  onClick,
  onFailed,
  onUnavailable,
}: {
  onToken: (token: string, nonce: string) => void;
  onClick: () => void;
  onFailed: () => void;
  onUnavailable: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const token = useEffectEvent(onToken);
  const click = useEffectEvent(onClick);
  const failed = useEffectEvent(onFailed);
  const unavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    if (iosStandalone()) return unavailable();
    let cancelled = false;
    Promise.all([loadGoogleIdentity(), makeNonce()])
      .then(([google, nonce]) => {
        if (cancelled || !box.current) return;
        google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: nonce.hashed,
          callback: ({ credential }) => (credential ? token(credential, nonce.raw) : failed()),
        });
        google.accounts.id.renderButton(box.current, {
          type: "icon",
          theme: "outline",
          size: "large",
          shape: "rectangular",
          locale: "el",
          click_listener: () => click(),
        });
      })
      .catch(() => {
        if (!cancelled) unavailable();
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Same footprint as ProviderButton, so nothing moves when the iframe arrives.
  return <div ref={box} className="flex h-11 w-16 items-center justify-center" />;
}

function ProviderButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-11 w-16 items-center justify-center rounded-md border border-border bg-panel-2 hover:border-muted"
    >
      {children}
    </button>
  );
}

function GoogleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
