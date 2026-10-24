import type { ReactNode } from "react";

import { BrandLock } from "@/components/brand/brand-lock";

/** The frame of the Programare's pages (/programare/<key> and its «Mut»). */
export function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center bg-background p-4 sm:p-6">
      <div className="grid w-full max-w-lg gap-6 border border-border-muted bg-card p-6 sm:p-10">
        <BrandLock />
        {children}
      </div>
    </main>
  );
}

export function InvalidLink() {
  return (
    <div className="grid gap-3">
      <h1 className="text-2xl font-medium">Linkul nu este valid</h1>
      <p className="text-sm text-muted-foreground">
        Deschideți linkul complet din e-mail. Dacă tot nu merge, sunați la cabinet.
      </p>
    </div>
  );
}
