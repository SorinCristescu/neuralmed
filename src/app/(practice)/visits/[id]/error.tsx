"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { NMButton } from "@/components/nm/button";

// Visit-surface error (TASK-078, Voice & Tone reference row: "Transcription
// failed… Your audio is safe — retry, or write the note manually. Nothing
// was lost.").
export default function VisitError({ reset }: { reset: () => void }) {
  const { id } = useParams<{ id: string }>();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Consultația nu a putut fi încărcată.
      </p>
      <p className="max-w-md text-center text-sm text-muted-foreground">
        Înregistrarea audio și schița sunt în siguranță — nimic nu s-a
        pierdut. Reîncercați, sau documentați consultația manual.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <NMButton variant="ghost" size="sm" onClick={() => reset()}>
          Încearcă din nou
        </NMButton>
        <Link
          href={`/visits/${id}?manual=1`}
          className="text-sm underline underline-offset-4"
        >
          Documentați manual
        </Link>
      </div>
    </main>
  );
}
