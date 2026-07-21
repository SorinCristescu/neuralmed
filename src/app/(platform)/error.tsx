"use client";

import { NMButton } from "@/components/nm/button";

// Platform HQ error boundary (TASK-078). RO copy — product language is
// Romanian everywhere, including internal tooling.
export default function PlatformError({ reset }: { reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Pagina nu a putut fi încărcată.
      </p>
      <NMButton variant="ghost" size="sm" onClick={() => reset()}>
        Încearcă din nou
      </NMButton>
    </main>
  );
}
