import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/ContactDialog";
import { OPEN_GRAPH, SITE_URL } from "@/lib/site";

type Lang = "el" | "en";

const URLS = { el: `${SITE_URL}/contact`, en: `${SITE_URL}/en/contact` };

const COPY = {
  el: {
    title: "Επικοινωνία · AEPP Max",
    description: "Στείλε μας μια ερώτηση, ένα πρόβλημα ή μια ιδέα για το AEPP Max.",
    home: "/",
    back: "← Αρχική σελίδα",
  },
  en: {
    title: "Contact · AEPP Max",
    description: "Send us a question, a problem or an idea about AEPP Max.",
    home: "/en",
    back: "← Home",
  },
};

export function contactMetadata(lang: Lang): Metadata {
  const { title, description } = COPY[lang];
  return {
    title,
    description,
    alternates: { canonical: URLS[lang], languages: URLS },
    openGraph: { ...OPEN_GRAPH, url: URLS[lang], locale: lang === "el" ? "el_GR" : "en_US" },
  };
}

/** The contact form as a page, linked from the landing page's footer: /contact and /en/contact. */
export function ContactPage({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  return (
    <main lang={lang} className="min-h-dvh bg-bg px-4 py-10 text-sm text-text">
      <div className="mx-auto max-w-md space-y-6">
        <Link href={t.home} className="inline-block text-accent hover:underline">
          {t.back}
        </Link>
        <div className="relative overflow-hidden rounded-xl border border-border bg-panel">
          <ContactForm lang={lang} heading="h1" />
        </div>
      </div>
    </main>
  );
}
