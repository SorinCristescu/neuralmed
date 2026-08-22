"use client";

import * as React from "react";

import { useLandingLang } from "@/components/features/landing/lang-store";
import { LandingFooter, LandingNav } from "./chrome";

import "@/components/features/landing/landing.css";

// The public-site frame: scoped --lp-* palette (landing.css), the RO/EN
// attribute that Bi/BiT switch on, nav + footer. Pages mount their own
// motion root inside <main> (MotionRoot, or the landing's richer hook), so
// the chrome is never animated twice.
export function MarketingShell({ children }: { children: React.ReactNode }) {
  const lang = useLandingLang();
  return (
    <div
      id="nm-root"
      data-lang={lang}
      className="bg-(--lp-bg) text-(--lp-ink)"
      style={{ overflowX: "clip" }}
    >
      <LandingNav />
      <main>{children}</main>
      <LandingFooter />
    </div>
  );
}
