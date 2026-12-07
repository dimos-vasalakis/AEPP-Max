import { describe, expect, it } from "vitest";
import { newPasswordError, sendError, signInError } from "./authMessages";

describe("auth messages", () => {
  it("explains a wrong password, and how to get in without one", () => {
    const text = signInError({
      status: 400,
      code: "invalid_credentials",
      message: "Invalid login credentials",
    });
    expect(text).toMatch(/Λάθος email ή κωδικός/);
    expect(text).toMatch(/Ξέχασες τον κωδικό/);
    expect(signInError({ code: "email_not_confirmed", message: "x" })).toMatch(/Επιβεβαίωσε/);
  });

  it("tells a leaked password from a merely weak one", () => {
    const weak = { code: "weak_password", message: "x" };
    expect(newPasswordError({ ...weak, reasons: ["pwned"] })).toMatch(/διαρρεύσει/);
    expect(newPasswordError({ ...weak, reasons: ["characters"] })).toMatch(/αδύναμος/);
  });

  it("keeps the email-link messages", () => {
    expect(
      sendError({ code: "otp_disabled", message: "Signups not allowed for otp" }, "signin"),
    ).toMatch(/Κάνε πρώτα εγγραφή/);
    // A reset for an unknown email isn't an error; any other failure keeps Supabase's reason.
    expect(sendError({ message: "boom" }, "reset")).toBe("Η αποστολή απέτυχε: boom");
  });

  it("tells a stale session to ask for a reset link", () => {
    expect(newPasswordError({ code: "reauthentication_needed", message: "x" })).toMatch(/Ξέχασες/);
    expect(newPasswordError({ code: "same_password", message: "x" })).toMatch(/ήδη/);
  });
});
