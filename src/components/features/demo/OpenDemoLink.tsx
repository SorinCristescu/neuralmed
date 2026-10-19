"use client";

import { MonitorPlay } from "lucide-react";

// "Deschide cabinetul demo" (docs/plans/cabinet-demo.md §Step 8). Shown in
// the REAL app only, when the demo deployment's address is configured. The
// shared Clerk session signs the visitor in there; the active organization
// picks which demo cabinet opens.
//
//   practice app  → `${NEXT_PUBLIC_DEMO_APP_URL}/dashboard`
//   platform app  → /api/platform/open-demo (grants staff access first)

export function OpenDemoLink({ variant = "practice" }: { variant?: "practice" | "platform" }) {
  const base = process.env.NEXT_PUBLIC_DEMO_APP_URL?.replace(/\/+$/, "");
  if (!base || process.env.NEXT_PUBLIC_DEMO_MODE === "1") return null;
  const href = variant === "platform" ? "/api/platform/open-demo" : `${base}/dashboard`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className="flex items-center gap-2 border border-border-muted px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
    >
      <MonitorPlay className="size-4 shrink-0" aria-hidden />
      <span className="group-data-[collapsible=icon]:sr-only">
        {variant === "platform" ? "Cabinetul meu demo" : "Deschide cabinetul demo"}
      </span>
    </a>
  );
}
