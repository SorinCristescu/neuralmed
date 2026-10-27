"use client";

import * as React from "react";
import Link from "next/link";
import { CircleCheck, TriangleAlert } from "lucide-react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { nmButtonVariants } from "@/components/nm/button";
import type { FormSchema } from "@/features/forms/schema";
import { answerMyFollowup } from "@/features/followup/server/portal-actions";
import { notify } from "@/lib/toast";

// The follow-up questionnaire in the portal (ticket #93): the form the Medic
// chose, answered once. The answers reach the Medic, who is told when they
// need attention; an emergency does not wait for that, hence the 112 line.

export function FollowupAnswer({ followupId, schema, physicianName }: { followupId: string; schema: FormSchema; physicianName: string }) {
  const [done, setDone] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (done) {
    return (
      <div className="grid gap-4 rounded-[var(--r-card)] border border-border-muted bg-card p-6 text-center" data-doc="follow-up-trimis">
        <CircleCheck aria-hidden className="mx-auto size-8 text-success" />
        <p className="font-sans text-lg font-semibold">Mulțumim!</p>
        <p className="text-sm text-muted-foreground">Răspunsurile au ajuns la {physicianName}. Dacă e nevoie, cabinetul vă contactează.</p>
        <Link href="/portal" transitionTypes={["nav-back"]} data-slot="nm-button" className={nmButtonVariants({ size: "sm", className: "mx-auto w-fit" })}>
          Înapoi acasă
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-4" data-doc="follow-up-portal">
      <p role="note" className="flex items-start gap-2 rounded-[var(--r-card)] border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        Răspunsurile ajung la medic, dar nu sunt citite imediat. Pentru o urgență sunați la 112.
      </p>
      <div className="rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:p-6">
        <FormRenderer
          schema={schema}
          surface="patient"
          idPrefix={`fu-${followupId}`}
          submitLabel={busy ? "Se trimite…" : "Trimite răspunsurile"}
          disabled={busy}
          onSubmit={async (values) => {
            setBusy(true);
            const res = await answerMyFollowup({ followupId, values });
            setBusy(false);
            if (res.ok) setDone(true);
            else notify.error(res.error === "invalid" ? "Verificați răspunsurile și încercați din nou." : "Acest follow-up nu mai așteaptă un răspuns.");
          }}
        />
      </div>
    </div>
  );
}
