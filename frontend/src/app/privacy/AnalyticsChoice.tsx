"use client";

import { analyticsEnabled, resetConsent, useConsent } from "@/lib/analytics";

/** The student's answer to the consent banner on this browser, and a way to change it. */
export function AnalyticsChoice() {
  const consent = useConsent();
  if (!analyticsEnabled || consent === "unknown") return null;
  const answer =
    consent === "granted" ? "τα αποδέχτηκες" : consent === "denied" ? "τα απέρριψες" : "δεν έχεις απαντήσει ακόμα";
  return (
    <p>
      Σε αυτόν τον browser {answer}.{" "}
      {consent !== "none" ? (
        <button type="button" onClick={resetConsent} className="text-accent hover:underline">
          Αλλαγή επιλογής
        </button>
      ) : null}
    </p>
  );
}
