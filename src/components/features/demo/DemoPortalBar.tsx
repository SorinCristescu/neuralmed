"use client";

import * as React from "react";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

import { leaveDemoPatient } from "@/features/demo/server/actions";
import { notify } from "@/lib/toast";

// The portal on the demo (#95): who the visitor sees it as, and the way back
// to the cabinet. Demo-only, never in a documentation picture.

export function DemoPortalBar({ patientName }: { patientName: string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  function back() {
    startTransition(async () => {
      const r = await leaveDemoPatient();
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      router.push("/demo-cabinet");
    });
  }
  return (
    <div
      data-doc-hide
      data-doc="bara-demo-portal"
      className="flex items-center justify-between gap-3 border-b border-primary bg-primary-soft px-4 py-2 text-sm text-foreground"
    >
      <span className="min-w-0 truncate">
        Demo: vedeți portalul ca <b>{patientName}</b>.
      </span>
      <button
        type="button"
        onClick={back}
        disabled={pending}
        className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-primary-strong underline-offset-4 hover:underline disabled:opacity-60"
      >
        <ArrowLeft aria-hidden className="size-3.5" /> Înapoi la cabinet
      </button>
    </div>
  );
}
