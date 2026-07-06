"use client";

import { NMButton } from "@/components/nm/button";

// Error state with retry (PRD § UI/UX — Patients: "Error retry banner").
export default function PatientsError({ reset }: { reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Lista pacienților nu a putut fi încărcată.
      </p>
      <NMButton variant="ghost" size="sm" onClick={() => reset()}>
        Încearcă din nou
      </NMButton>
    </main>
  );
}
