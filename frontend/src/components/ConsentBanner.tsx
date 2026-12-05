"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { analyticsEnabled, setConsent, useConsent } from "@/lib/analytics";

const COPY = {
  el: {
    label: "Στατιστικά χρήσης",
    text:
      "Μετράμε πώς χρησιμοποιείται το AEPP Max (π.χ. πόσοι τρέχουν προγράμματα και πόσοι ξαναέρχονται), " +
      "για να το βελτιώνουμε· ποτέ τον κώδικα ή τις συνομιλίες σου. Αν δεχτείς, η εφαρμογή θυμάται " +
      "αυτή τη συσκευή (και τον λογαριασμό σου, αν έχεις συνδεθεί). Αν όχι, μετράμε μόνο ανώνυμα, " +
      "χωρίς να αποθηκεύσουμε στη συσκευή σου τίποτα πέρα από την απάντησή σου.",
    privacy: "Πολιτική απορρήτου",
    accept: "Αποδοχή",
    reject: "Απόρριψη",
  },
  en: {
    label: "Usage statistics",
    text:
      "We measure how AEPP Max is used (e.g. how many people run programs and come back) to improve " +
      "it, never your code or chats. If you accept, the app remembers this device (and your account, " +
      "if you're signed in). If not, we only count anonymously, storing nothing on your device but your answer.",
    privacy: "Privacy policy (Greek)",
    accept: "Accept",
    reject: "Reject",
  },
};

/**
 * Asks once, on any page, before usage statistics start (lib/analytics.ts). Rejecting is
 * as easy as accepting; /privacy lets the student change the answer.
 */
export function ConsentBanner() {
  // "unknown" on the server and while hydrating: the answer lives in localStorage.
  const consent = useConsent();
  const english = usePathname().startsWith("/en");
  if (!analyticsEnabled || consent !== "none") return null;
  const copy = english ? COPY.en : COPY.el;
  return (
    <section
      aria-label={copy.label}
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-xl border border-border bg-panel p-4 font-sans text-sm text-text shadow-2xl"
    >
      <p className="font-semibold">{copy.label}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        {copy.text}{" "}
        <Link href="/privacy" className="text-accent hover:underline">
          {copy.privacy}
        </Link>
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setConsent("denied")}
          className="rounded-md border border-border bg-panel-2 px-3 py-1.5 font-medium hover:text-text"
        >
          {copy.reject}
        </button>
        <button
          type="button"
          onClick={() => setConsent("granted")}
          className="rounded-md border border-border bg-panel-2 px-3 py-1.5 font-medium hover:text-text"
        >
          {copy.accept}
        </button>
      </div>
    </section>
  );
}
