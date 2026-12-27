import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

const languages = { el: SITE_URL, en: `${SITE_URL}/en` };
const contact = { el: `${SITE_URL}/contact`, en: `${SITE_URL}/en/contact` };

/** The public pages worth finding: add new ones here. robots.txt links to it. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, alternates: { languages } },
    { url: `${SITE_URL}/en`, alternates: { languages } },
    { url: `${SITE_URL}/editor` },
    { url: `${SITE_URL}/privacy` },
    { url: contact.el, alternates: { languages: contact } },
    { url: contact.en, alternates: { languages: contact } },
  ];
}
