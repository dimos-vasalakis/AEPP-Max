/** The site's public address, for what needs full URLs (sitemap, structured data, previews). */
export const SITE_URL = "https://aeppmax.gr";

/**
 * The preview a shared link shows. A page that sets its own `openGraph` replaces the
 * layout's whole (Next merges shallowly), so it spreads this one first.
 */
export const OPEN_GRAPH = {
  type: "website" as const,
  siteName: "AEPP Max",
  images: [{ url: `${SITE_URL}/og.png`, width: 1200, height: 630, alt: "AEPP Max" }],
};
