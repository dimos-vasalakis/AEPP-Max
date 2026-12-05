import type { NextRequest } from "next/server";

// PostHog's endpoint on our own domain (lib/analytics.ts `api_host`), so ad blockers
// don't drop the statistics. A rewrite would forward every header, the Supabase session
// cookie included; this forwards only what PostHog needs: the payload, its type and
// encoding, the browser (for device stats), and the client's IP, which cookieless mode
// hashes to count visitors without storing anything on the device.
const API = "https://eu.i.posthog.com";
const ASSETS = "https://eu-assets.i.posthog.com";
const FORWARDED = ["content-type", "content-encoding", "user-agent", "accept"];

async function forward(request: NextRequest): Promise<Response> {
  const { pathname, search } = request.nextUrl;
  const path = pathname.slice("/ingest".length);
  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Vercel sets x-forwarded-for itself, client first.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (ip) headers.set("x-forwarded-for", ip);
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
  let upstream: Response;
  try {
    upstream = await fetch(`${path.startsWith("/static/") ? ASSETS : API}${path}${search}`, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    return new Response(null, { status: 502 });
  }
  // fetch has already decoded the body, so its encoding and length no longer apply.
  const out = new Headers();
  for (const name of ["content-type", "cache-control"]) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { forward as GET, forward as POST };
