"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

// Class-based theming (next-themes). Light is the NM default; dark uses the
// DS dark-section palette. No system-preference tracking — the physician's
// explicit choice wins (stored in localStorage).
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
