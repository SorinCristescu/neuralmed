"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

// The portal on the demo (#95): whose portal it is, and the way back to the
// cabinet. Demo-only, never in a documentation picture, and not inside the
// split screen's frame (#294), where the page around it says it already.

const noSubscribe = () => () => {};

export function DemoPortalBar({ patientName }: { patientName: string }) {
  const framed = React.useSyncExternalStore(noSubscribe, () => window.self !== window.top, () => false);
  if (framed) return null;
  return (
    <div
      data-doc-hide
      data-doc="bara-demo-portal"
      className="flex items-center justify-between gap-3 border-b border-primary bg-primary-soft px-4 py-2 text-sm text-foreground"
    >
      <span className="min-w-0 truncate">
        Demo: vedeți portalul ca <b>{patientName}</b>.
      </span>
      <Link
        href="/demo-cabinet"
        className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-primary-strong underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-3.5" /> Înapoi la cabinet
      </Link>
    </div>
  );
}
