import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { roRO } from "@clerk/localizations";
import { Geist_Mono, Inter } from "next/font/google";
import { ThemeScript } from "@/components/theme-script";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// NeuralMed DS (docs/design.md): Inter carries display/headings; Geist Mono
// carries body, labels, buttons, captions. Romanian diacritics need
// latin-ext.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  // Absolute base for OG/canonical URLs (TASK-086 SEO) — social scrapers
  // refuse relative image/url fields.
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://neuralmed.io"),
  title: {
    default: "NeuralMed",
    template: "%s · NeuralMed",
  },
  description:
    "NeuralMed automatizează munca din jurul actului medical — recepție, documentație clinică, follow-up pacienți și raportare CNAS — fără să automatizeze vreodată decizia clinică.",
  // Brand icons in public/assets (favicon.ico is also src/app/favicon.ico,
  // which Next serves at /favicon.ico).
  icons: {
    icon: [
      { url: "/assets/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/assets/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: { url: "/assets/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider localization={roRO}>
      <html
        lang="ro"
        suppressHydrationWarning
        // The landing sets scroll-behavior:smooth (scoped via :has); this
        // attr restores Next's pre-16 override so SPA navigations and
        // back/forward scroll restoration still jump instantly (see the
        // bundled guide upgrading/version-16.md § Scroll Behavior Override).
        data-scroll-behavior="smooth"
        className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
      >
        <head>
          {/* Sets the .dark class during HTML parsing, before first paint
              (see the guide referenced in theme-script.tsx). */}
          <ThemeScript />
        </head>
        <body className="min-h-full flex flex-col">
          {children}
          <Toaster />
        </body>
      </html>
    </ClerkProvider>
  );
}
