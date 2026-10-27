"use client";

import * as React from "react";

import { ShowFormsQrButton } from "@/components/features/onboarding/ShowFormsQrButton";
import { formsSectionState } from "@/features/onboarding/formsReadiness";
import type { OutstandingForm } from "@/features/onboarding/server/assign";
import { listOutstandingForms } from "@/features/onboarding/server/assignment-actions";
import { formatAppTime } from "@/lib/datetime";

// «Formulare» in the appointment dialog (#106). The forms are read when the
// dialog opens, not for every card on the calendar:
//   - nothing assigned: a success line;
//   - everything done: the completed forms with their date, no code;
//   - otherwise: «Arată codul QR» and the forms still missing.
// If the read fails, the code button stays: the desk can still hand over the
// forms, and an error never reads as "nothing to fill".

const line = "font-mono text-xs uppercase tracking-[0.04em]";

export function AppointmentFormsSection({ appointmentId }: { appointmentId: string }) {
  const [forms, setForms] = React.useState<OutstandingForm[] | "error" | null>(null);

  React.useEffect(() => {
    let live = true;
    listOutstandingForms({ appointmentId })
      .then((r) => live && setForms(r.ok ? r.forms : "error"))
      .catch(() => live && setForms("error"));
    return () => {
      live = false;
    };
  }, [appointmentId]);

  if (forms === null) return <p className={`${line} text-faint`}>Se încarcă formularele…</p>;
  if (forms === "error") return <ShowFormsQrButton appointmentId={appointmentId} />;

  const state = formsSectionState(forms);
  if (state.kind === "nothing") {
    return (
      <p className={`${line} text-success`} data-doc="formulare-nimic">
        <span aria-hidden>■ </span>Nimic de completat pentru această programare.
      </p>
    );
  }
  if (state.kind === "done") {
    return (
      <ul className="grid gap-1" data-doc="formulare-completate">
        {state.forms.map((f) => (
          <li key={f.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className={`${line} text-success`}>
              <span aria-hidden>■ </span>
              {f.status === "waived" ? "Renunțat" : "Completat"}
            </span>
            <span>{f.formName}</span>
            {f.completedAt && (
              <span className="font-mono text-xs text-muted-foreground">{formatAppTime(f.completedAt, "d MMMM")}</span>
            )}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="grid gap-1.5">
      <ul className="grid gap-1" data-doc="formulare-lipsa">
        {state.forms.map((f) => (
          <li key={f.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className={`${line} ${f.inOfficeOnly ? "text-danger-strong" : "text-warning"}`}>
              <span aria-hidden>{f.inOfficeOnly ? "▲ " : "▶ "}</span>
              {f.inOfficeOnly ? "La cabinet" : "Lipsește"}
            </span>
            <span>{f.formName}</span>
          </li>
        ))}
      </ul>
      <ShowFormsQrButton appointmentId={appointmentId} />
    </div>
  );
}
