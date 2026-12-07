/** Greek text for Supabase Auth's errors on the login and new-password pages. */

/** The shortest password the forms accept (Supabase's own minimum may be lower, never higher). */
export const MIN_PASSWORD = 8;

/** Where a reset link (and Ρυθμίσεις) leads: the page that sets a new password. */
export const PASSWORD_PATH = "/password";

type AuthErrorLike = { status?: number; code?: string; message: string };

const RATE_LIMIT = "Στάλθηκαν πολλά email πρόσφατα. Περίμενε λίγο και δοκίμασε ξανά.";
type WeakPasswordError = AuthErrorLike & { reasons?: string[] };

function rateLimited(error: AuthErrorLike): boolean {
  return error.status === 429 || error.code === "over_email_send_rate_limit";
}

/** A failed email send: a sign-in or sign-up link, or a reset link. */
export function sendError(error: AuthErrorLike, mode: "signin" | "signup" | "reset"): string {
  // Supabase's mailer allows only a few emails per hour.
  if (rateLimited(error)) return RATE_LIMIT;
  if (
    mode === "signin" &&
    (error.code === "otp_disabled" || /signups not allowed/i.test(error.message))
  ) {
    return "Δεν υπάρχει λογαριασμός με αυτό το email. Κάνε πρώτα εγγραφή.";
  }
  return `Η αποστολή απέτυχε: ${error.message}`;
}

/** A failed sign-in with email and password. */
export function signInError(error: AuthErrorLike): string {
  if (error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message)) {
    // Accounts made before passwords existed have none: say how to get in anyway.
    return "Λάθος email ή κωδικός. Αν δεν έχεις ορίσει κωδικό, μπες με σύνδεσμο στο email ή πάτα «Ξέχασες τον κωδικό;».";
  }
  if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message)) {
    return "Επιβεβαίωσε πρώτα το email σου, από τον σύνδεσμο που σου στείλαμε.";
  }
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return "Πολλές προσπάθειες. Περίμενε λίγο και δοκίμασε ξανά.";
  }
  return `Η σύνδεση απέτυχε: ${error.message}`;
}

/** A failed new password (`updateUser`). */
export function newPasswordError(error: WeakPasswordError): string {
  if (error.code === "same_password" || /different from the old password/i.test(error.message)) {
    return "Αυτός είναι ήδη ο κωδικός σου. Διάλεξε άλλον.";
  }
  if (error.code === "weak_password") return weakPassword(error);
  if (error.code === "reauthentication_needed" || error.code === "session_not_found") {
    return "Για να αλλάξεις κωδικό, ζήτησε σύνδεσμο με «Ξέχασες τον κωδικό;» στη σελίδα σύνδεσης.";
  }
  return `Η αλλαγή κωδικού απέτυχε: ${error.message}`;
}

/** Supabase's own rules: its length, required characters, or a leaked-password check. */
function weakPassword({ reasons = [] }: WeakPasswordError): string {
  if (reasons.includes("pwned")) {
    return "Αυτός ο κωδικός έχει διαρρεύσει σε παραβίαση άλλης σελίδας. Διάλεξε άλλον.";
  }
  return "Ο κωδικός είναι πολύ αδύναμος: κάν' τον μεγαλύτερο, με πεζά, κεφαλαία, αριθμούς και σύμβολα.";
}
