/**
 * Google Identity Services: the «Σύνδεση με Google» button runs on our own origin and
 * hands us an ID token, which `signInWithIdToken` trades for a Supabase session. The
 * OAuth redirect instead sends students through <project>.supabase.co, and Google's
 * account chooser then says "to continue to <project>.supabase.co".
 */
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

export type GoogleIdentity = {
  accounts: {
    id: {
      initialize(config: {
        client_id: string;
        callback: (response: { credential?: string }) => void;
        nonce?: string;
      }): void;
      renderButton(
        parent: HTMLElement,
        options: {
          type: "standard" | "icon";
          theme?: "outline" | "filled_blue" | "filled_black";
          size?: "small" | "medium" | "large";
          shape?: "rectangular" | "square" | "circle" | "pill";
          locale?: string;
          click_listener?: () => void;
        },
      ): void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

let loading: Promise<GoogleIdentity> | null = null;

/** How long the login page waits for Google's script before showing the redirect button. */
const LOAD_TIMEOUT_MS = 5000;

/**
 * Loads Google's script once. A failed or stalled load (offline, blocked, a network that
 * drops the request) rejects, and can be tried again.
 */
export function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  loading ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      loading = null;
      script.onload = script.onerror = null;
      script.remove();
      reject(new Error("Google Identity Services did not load"));
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);
    script.onload = () => {
      clearTimeout(timer);
      if (window.google?.accounts?.id) resolve(window.google);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A fresh nonce: Google puts `hashed` (SHA-256, hex) in the ID token, and Supabase
 * checks it against `raw`, so a token taken from elsewhere can't be replayed here.
 */
export async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return { raw, hashed: hex(new Uint8Array(digest)) };
}

/**
 * The installed app on iOS (home-screen standalone mode) opens popups in a separate
 * browser that can't hand the token back, so it keeps the redirect sign-in.
 */
export function iosStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
