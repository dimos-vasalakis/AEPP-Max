import type { Metadata } from "next";
import { Ide } from "@/components/ide/Ide";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Editor · AEPP Max",
  alternates: { canonical: `${SITE_URL}/editor` },
};

/** The IDE ("Συνέχεια στον browser" on the landing page, and the installed app's start). */
export default function EditorPage() {
  return <Ide />;
}
