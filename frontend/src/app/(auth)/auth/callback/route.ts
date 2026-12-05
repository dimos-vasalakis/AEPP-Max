import type { EmailOtpType } from "@supabase/supabase-js";
import { after, NextResponse } from "next/server";
import {
  posthogLogger,
  posthogLoggerProvider,
  SeverityNumber,
} from "@/instrumentation";
import { safeNext } from "@/lib/redirect";
import { supabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

const EMAIL_OTP_TYPES: readonly string[] = [
  "email",
  "signup",
  "magiclink",
  "invite",
  "recovery",
  "email_change",
];

function logAuthCallback(
  outcome: "completed" | "rejected",
  method: "code" | "token_hash" | "none",
) {
  posthogLogger?.emit({
    body: `auth_callback_${outcome}`,
    severityNumber: outcome === "completed" ? SeverityNumber.INFO : SeverityNumber.WARN,
    attributes: { auth_method: method, outcome },
  });

  // Route handlers can be frozen once the response is returned; flush afterward
  // without delaying the auth redirect or allowing telemetry failures to surface.
  after(async () => {
    if (posthogLoggerProvider) {
      await posthogLoggerProvider.forceFlush().catch(() => {});
    }
  });
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = safeNext(searchParams.get("next")) ?? "/editor";
  // Keep Supabase's reason (e.g. a wrong Google client secret) for the login page and the URL.
  const failed = new URL("/login", origin);
  for (const key of ["error", "error_code", "error_description"]) {
    const value = searchParams.get(key);
    if (value) failed.searchParams.set(key, value);
  }

  if (supabaseConfigured && (code || tokenHash)) {
    const supabase = await createClient();
    // Email links with a token_hash verify in any browser; a PKCE `code` (OAuth,
    // or the default email templates) only in the browser that started the flow.
    const { error } =
      tokenHash && type && EMAIL_OTP_TYPES.includes(type)
        ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType })
        : code
          ? await supabase.auth.exchangeCodeForSession(code)
          : { error: new Error("unsupported link") };
    if (!error) {
      logAuthCallback("completed", tokenHash ? "token_hash" : "code");
      return NextResponse.redirect(`${origin}${next}`);
    }
    logAuthCallback("rejected", tokenHash ? "token_hash" : "code");
    console.error("auth callback:", error.message);
    failed.searchParams.set("error_description", error.message);
  }
  if (!failed.searchParams.has("error")) failed.searchParams.set("error", "auth");
  if (!code && !tokenHash) logAuthCallback("rejected", "none");
  return NextResponse.redirect(failed);
}
