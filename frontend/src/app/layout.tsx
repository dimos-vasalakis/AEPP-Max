import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { ConsentBanner } from "@/components/ConsentBanner";
import { APP_LAUNCH_SCRIPT, INSTALL_INIT_SCRIPT } from "@/lib/installScript";
import { OPEN_GRAPH } from "@/lib/site";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const sans = Inter({ variable: "--font-inter", subsets: ["latin", "greek"] });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin", "greek"] });

export const metadata: Metadata = {
  title: "AEPP Max",
  description:
    "Περιβάλλον ανάπτυξης για ΓΛΩΣΣΑ με AI βοηθό, για την Πληροφορική των Πανελλαδικών.",
  // Each page's own title and description go in its preview too (Next fills them in).
  openGraph: OPEN_GRAPH,
  // Installed on iOS (app/manifest.ts): the name under the icon, and its own window.
  appleWebApp: { capable: true, title: "AEPP Max", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  themeColor: "#0c0c0e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: THEME_INIT_SCRIPT sets data-theme before React hydrates.
    <html lang="el" className={`${sans.variable} ${mono.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: APP_LAUNCH_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_INIT_SCRIPT }} />
      </head>
      <body>
        {children}
        <ConsentBanner />
      </body>
    </html>
  );
}
