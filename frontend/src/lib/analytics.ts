import type { PostHog } from "posthog-js";
import { useSyncExternalStore } from "react";
import type { Language } from "@/lib/glossa/types";
import type { PlanName } from "@/lib/plan";

// Usage statistics (PostHog, EU cloud), off while NEXT_PUBLIC_POSTHOG_KEY is unset.
// Nothing starts, or even loads, before the student answers the consent banner
// (ConsentBanner.tsx): accepted, PostHog remembers the browser (localStorage) and links a
// signed-in student's events to their user id; declined, it runs cookieless (nothing
// stored, counted anonymously by PostHog's server). Only the events below are sent, never
// code, chats or text from the page: no autocapture, session replay, heatmaps or surveys.
// /privacy describes all this: keep it true.

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
export const analyticsEnabled = Boolean(KEY);

export type Consent = "granted" | "denied";
const CONSENT_KEY = "aepp-analytics-consent";

/** The events and their properties: counts and choices only. */
type Events = {
  /** A new run (not a ΔΙΑΒΑΣΕ re-run): ▶, Αργή, Βηματική or the πίνακας τιμών. */
  program_run: {
    language: Language;
    mode: "run" | "slow" | "step" | "trace";
    status: string;
    autofill: boolean;
  };
  program_saved: { language: Language; first: boolean };
  agent_message: { mode: "ask" | "agent" };
  signup_started: { method: "email" | "google" };
  checkout_started: Record<string, never>;
};

// posthog-js, once started: loaded only then, so pages never ship it to students who
// didn't answer (or with the key unset).
let client: Promise<PostHog> | null = null;
// This page's answer, for when storage is blocked: the banner still goes away.
let answer: Consent | null = null;
const listeners = new Set<() => void>();

export function readConsent(): Consent | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    if (value === "granted" || value === "denied") return value;
  } catch {}
  return answer;
}

function subscribeConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The student's answer: "none" before it, "unknown" on the server and while hydrating. */
export function useConsent(): Consent | "none" | "unknown" {
  return useSyncExternalStore(
    subscribeConsent,
    () => readConsent() ?? "none",
    () => "unknown",
  );
}

/** The banner's answer: remembered, and PostHog starts in that mode. */
export function setConsent(consent: Consent) {
  answer = consent;
  try {
    localStorage.setItem(CONSENT_KEY, consent);
  } catch {
    // Storage blocked: it holds for this page only, and the banner asks again next time.
  }
  start(consent);
  listeners.forEach((listener) => listener());
}

/** Changing the answer (/privacy): forget it and reload, so the banner asks again. */
export function resetConsent() {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {}
  window.location.reload();
}

/** Starts PostHog if the student already answered. instrumentation-client.ts calls it. */
export function initAnalytics() {
  const consent = readConsent();
  if (consent) start(consent);
}

function start(consent: Consent) {
  if (!KEY || client) return;
  // Declined after accepting once (a reset): drop what PostHog kept from then.
  if (consent === "denied") forgetBrowser();
  client = import("posthog-js").then(({ default: posthog }) => {
    posthog.init(KEY, {
      api_host: "/ingest", // app/ingest: our domain (ad blockers), without our cookies
      ui_host: "https://eu.posthog.com",
      defaults: "2026-05-30",
      cookieless_mode: consent === "denied" ? "always" : undefined,
      persistence: "localStorage", // no cookie riding along on every request to our site
      person_profiles: "identified_only",
      autocapture: false,
      rageclick: false,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_exceptions: false, // Sentry has them
      capture_performance: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      disable_external_dependency_loading: true, // never load PostHog's scripts at runtime
      advanced_disable_flags: true, // no feature flags
      mask_all_text: true,
      mask_all_element_attributes: true,
      mask_personal_data_properties: true,
      // No location from the IP: /privacy says it's used for nothing else.
      before_send: (event) => {
        if (event) event.properties.$geoip_disable = true;
        return event;
      },
    });
    return posthog;
  });
}

function forgetBrowser() {
  for (const storage of ["localStorage", "sessionStorage"] as const) {
    try {
      const store = window[storage];
      for (const key of Object.keys(store)) {
        if (key.startsWith("ph_") || key.startsWith("__ph")) store.removeItem(key);
      }
    } catch {}
  }
}

export function track<E extends keyof Events>(event: E, properties: Events[E]) {
  void client?.then((posthog) => posthog.capture(event, properties));
}

/**
 * Links this browser's events to the signed-in student (their user id, never the email),
 * with their plan; on sign-out starts a new anonymous visitor. Only with consent.
 */
export function identify(userId: string | null, plan: PlanName | null) {
  if (!client || readConsent() !== "granted") return;
  void client.then((posthog) => {
    if (userId) posthog.identify(userId, plan ? { plan } : {});
    else if (posthog.get_property("$user_state") === "identified") posthog.reset();
  });
}

/**
 * Before deleting the account: from here on, events are a new anonymous visitor's, so
 * nothing sent after PostHog's deletion (this page leaving, the reload) recreates the
 * deleted student's person.
 */
export async function forgetUser() {
  const posthog = await client;
  posthog?.reset();
}
