"use client";

import { NMButton } from "@/components/nm/button";

// Group-level error boundary (TASK-078, PRD § UI/UX + Voice & Tone: errors
// are plain, never cute, and always name the recovery path). Route-specific
// boundaries (patients, dashboard, visits) render richer variants; this is
// the floor for every other practice screen.
export default function PracticeError({ reset }: { reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Pagina nu a putut fi încărcată.
      </p>
      <p className="max-w-md text-center text-sm text-muted-foreground">
        Datele dumneavoastră sunt în siguranță — nimic nu s-a pierdut.
        Reîncercați; dacă problema persistă, reîncărcați aplicația.
      </p>
      <NMButton variant="ghost" size="sm" onClick={() => reset()}>
        Încearcă din nou
      </NMButton>
    </main>
  );
}
