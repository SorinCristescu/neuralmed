"use client";

import * as React from "react";

import { HandOverButton } from "@/components/features/kiosk/HandOverButton";
import { ShowFormsQrButton } from "@/components/features/onboarding/ShowFormsQrButton";
import { OutstandingFormList } from "@/components/features/onboarding/OutstandingWork";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import {
  listOutstandingForms,
  reassignForms,
} from "@/features/onboarding/server/assignment-actions";
import type { OutstandingForm } from "@/features/onboarding/server/assign";
import { notify } from "@/lib/toast";

// The readiness drill-in (W9 UI, plan phase A). "Who is ready" is a glance;
// this is the answer to "what exactly are they missing".
//
// ⚠️ FETCHES ON OPEN, not on mount. A day with 30 appointments would otherwise
// fire 30 queries to populate dialogs nobody opened. The badge already answers
// the at-a-glance question from data the page fetched once.

export function ReadinessDialog({
  appointmentId,
  patientId,
  patientName,
  trigger,
}: {
  appointmentId: string;
  patientId: string;
  patientName: string;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const [forms, setForms] = React.useState<OutstandingForm[] | null>(null);
  const [pending, setPending] = React.useState(false);

  const load = React.useCallback(async () => {
    const result = await listOutstandingForms({ appointmentId });
    if (!result.ok) {
      notify.error(result.error.message);
      // null keeps the "loading" copy rather than showing an empty list — an
      // error must never be indistinguishable from "nothing outstanding".
      return;
    }
    setForms(result.forms);
  }, [appointmentId]);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next && forms === null) void load();
  }

  async function handleReassign() {
    if (pending) return;
    setPending(true);
    try {
      const result = await reassignForms({ appointmentId, patientId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(
        result.written > 0
          ? `${result.written} formulare adăugate.`
          : "Nimic nou de repartizat.",
      );
      await load();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogTrigger asChild>{trigger}</NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Formulare — {patientName}</NMDialogTitle>
          <NMDialogDescription>
            Ce mai are de completat pacientul pentru această programare.
          </NMDialogDescription>
        </NMDialogHeader>

        <div className="grid gap-4">
          {forms === null ? (
            <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
              Se încarcă…
            </p>
          ) : (
            <div data-doc="formulare-pacient">
              <OutstandingFormList forms={forms} />
            </div>
          )}

          {/* W11 — the kiosk hand-over. It belongs HERE because this is where
              a receptionist stands when they discover a patient still owes
              forms: §6.5's fallback is "hand over a tablet", and making them
              navigate elsewhere to do it is how the fallback goes unused. */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-muted pt-4">
            <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
              Pacientul e la cabinet?
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <ShowFormsQrButton appointmentId={appointmentId} />
              <HandOverButton
                patientId={patientId}
                appointmentId={appointmentId}
              />
            </div>
          </div>

          {/* §6.4 runs the engine on creation, on type change and on a
              schedule. This is the manual fourth trigger — the booking funnel
              swallows engine errors so a patient at the desk still gets their
              appointment, which means a failure needs a way back. */}
          <NMDialogFooter closeSize="sm" closeDisabled={pending}>
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReassign}
              disabled={pending}
            >
              {pending ? "Se recalculează…" : "Recalculează formularele"}
            </NMButton>
          </NMDialogFooter>
        </div>
      </NMDialogContent>
    </NMDialog>
  );
}
