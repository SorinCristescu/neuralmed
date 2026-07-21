"use client";

import { NMButton } from "@/components/nm/button";

// Visit-surface error (TASK-078, Voice & Tone reference row: "Transcription
// failed… Your audio is safe — retry, or write the note manually. Nothing
// was lost.").
export default function VisitError({ reset }: { reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Consultația nu a putut fi încărcată.
      </p>
      <p className="max-w-md text-center text-sm text-muted-foreground">
        Înregistrarea audio și schița sunt în siguranță — nimic nu s-a
        pierdut. Reîncercați, sau adăugați „?manual=1" la adresă pentru nota
        manuală.
      </p>
      <NMButton variant="ghost" size="sm" onClick={() => reset()}>
        Încearcă din nou
      </NMButton>
    </main>
  );
}
