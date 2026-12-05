import { type NextRequest, NextResponse } from "next/server";
import { authLinkTarget } from "@/lib/redirect";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  // next.config's skipTrailingSlashRedirect is for /ingest (which this skips): pages keep
  // one address each, as Next would have redirected them.
  const { pathname } = request.nextUrl;
  if (pathname.length > 1 && pathname.endsWith("/")) {
    // A plain URL: a NextURL clone would put the slash back.
    const url = new URL(request.url);
    url.pathname = pathname.replace(/\/+$/, "") || "/";
    return NextResponse.redirect(url, 308);
  }
  // A sign-in link that landed outside /auth/callback (see authLinkTarget).
  const target = authLinkTarget(request.nextUrl);
  if (target) return NextResponse.redirect(target);
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!monitoring|ingest|_next/static|_next/image|icon.png|apple-icon.png|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
