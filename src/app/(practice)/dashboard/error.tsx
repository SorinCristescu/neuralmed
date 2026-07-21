"use client";

import Link from "next/link";

import { NMButton } from "@/components/nm/button";

// Dashboard error (TASK-078, PRD § UI/UX Dashboard: "queue failure never
// hides the manual-note button") — even with the home route down, the
// physician can always reach a patient record and document manually.
export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Panoul nu a putut fi încărcat.
      </p>
      <p className="max-w-md text-center text-sm text-muted-foreground">
        Schițele și programările nu s-au pierdut. Documentarea manuală
        funcționează oricând din{" "}
        <Link href="/patients" className="underline underline-offset-4">
          fișa pacientului
        </Link>
        .
      </p>
      <NMButton variant="ghost" size="sm" onClick={() => reset()}>
        Încearcă din nou
      </NMButton>
    </main>
  );
}
