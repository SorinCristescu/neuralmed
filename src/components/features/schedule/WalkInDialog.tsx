"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { HandOverButton } from "@/components/features/kiosk/HandOverButton";
import { ShowFormsQrButton } from "@/components/features/onboarding/ShowFormsQrButton";
import { PatientMatchPrompt } from "@/components/features/patients/PatientMatchPrompt";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogClose,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import type { PatientCandidate } from "@/features/patients/server/identity";
import { registerWalkIn } from "@/features/schedule/server/actions";
import type { CalendarPhysician, CalendarVisitType } from "@/features/schedule/server/appointments";
import type { Slot } from "@/features/schedule/server/slots";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";

import { eligiblePhysicians, patientInput, type BookingPatientInput } from "./calendar/booking";
import { PatientPicker, type PatientChoice } from "./calendar/PatientPicker";

// «Pacient sosit» (spec #1, D7; ticket #10): a patient who walks in without
// an appointment. The same patient form as «Programare nouă», without a date
// or an hour: the appointment is now, on the Canal «direct». Once booked, the
// dialog turns into the forms on the spot — the QR or a tablet — because the
// patient is standing at the desk and nothing is sent to their phone.

type Done = { appointmentId: string; patientId: string; patientName: string; at: string; physician: string };

const hour = (iso: string | Date) => formatAppTime(iso, "HH:mm");

function nameOf(choice: PatientChoice): string {
  if (choice.kind === "chosen") return choice.patient.fullName;
  if (choice.kind === "new") return `${choice.fields.firstName} ${choice.fields.familyName}`.trim();
  return "";
}

export function WalkInDialog({
  children,
  physicians,
  visitTypes,
  defaultPhysicianId,
  onBooked,
}: {
  children: React.ReactNode;
  physicians: CalendarPhysician[];
  visitTypes: CalendarVisitType[];
  /** The calendar's physician filter, or the signed-in physician on Azi. */
  defaultPhysicianId?: string;
  /** The calendar refetches its range. Left out (Azi), the page refreshes. */
  onBooked?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [now, setNow] = React.useState(() => new Date());
  const [saving, setSaving] = React.useState(false);
  const [patient, setPatient] = React.useState<PatientChoice>({ kind: "none" });
  const [confirm, setConfirm] = React.useState<{ message: string; candidates: PatientCandidate[] } | null>(null);
  const [busy, setBusy] = React.useState<Slot[] | null>(null);
  const [done, setDone] = React.useState<Done | null>(null);
  const [visitTypeId, setVisitTypeId] = React.useState(visitTypes[0]?.id ?? "");
  const [physicianId, setPhysicianId] = React.useState(defaultPhysicianId ?? physicians[0]?.id ?? "");

  const visitType = visitTypes.find((v) => v.id === visitTypeId);
  const eligible = eligiblePhysicians(physicians, visitType);
  const effectivePhysicianId = eligible.some((p) => p.id === physicianId) ? physicianId : (eligible[0]?.id ?? "");

  const onOpenChange = (next: boolean) => {
    if (next) {
      setNow(new Date());
      setPatient({ kind: "none" });
      setConfirm(null);
      setBusy(null);
      setDone(null);
      if (defaultPhysicianId) setPhysicianId(defaultPhysicianId);
    }
    setOpen(next);
  };

  const book = async (input: BookingPatientInput | null, startsAt?: string) => {
    if (!input) {
      notify.error(
        patient.kind === "new"
          ? "Completați datele pacientului nou."
          : "Alegeți pacientul sau adăugați un pacient nou.",
      );
      return;
    }
    if (!visitTypeId || !effectivePhysicianId) {
      notify.error("Alegeți tipul de vizită și medicul.");
      return;
    }
    setSaving(true);
    try {
      const result = await registerWalkIn({
        visitTypeId,
        physicianId: effectivePhysicianId,
        patient: input,
        ...(startsAt ? { startsAt } : {}),
      });
      if (result.ok) {
        if (result.notice) notify.success(result.notice);
        setDone({
          appointmentId: result.appointmentId,
          patientId: result.patientId,
          patientName: nameOf(patient),
          at: startsAt ?? new Date().toISOString(),
          physician: eligible.find((p) => p.id === effectivePhysicianId)?.name ?? "",
        });
        if (onBooked) await onBooked();
        else router.refresh();
      } else if (result.error.code === "CONFIRM_PATIENT" && "candidates" in result.error && result.error.candidates) {
        setConfirm({ message: result.error.message, candidates: result.error.candidates });
      } else if (result.error.code === "CONFLICT" && "alternatives" in result.error) {
        setBusy(result.error.alternatives ?? []);
      } else {
        notify.error(result.error.message);
      }
    } catch {
      notify.error("Programarea nu a putut fi creată — verificați conexiunea.");
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void book(patientInput(patient));
  };

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogTrigger asChild>{children}</NMDialogTrigger>
      <NMDialogContent className="sm:w-full sm:max-w-xl">
        {done ? (
          <>
            <NMDialogHeader>
              <NMDialogTitle>{done.patientName || "Pacientul"} e programat</NMDialogTitle>
              <NMDialogDescription>
                Azi, {hour(done.at)} · {done.physician}
              </NMDialogDescription>
            </NMDialogHeader>
            <section className="grid gap-3 border border-border p-4">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Formularele, la cabinet
              </p>
              <p className="text-sm">
                Nu i se trimite nimic pe telefon. Arătați-i codul QR sau predați-i o tabletă, ca să le completeze în
                sala de așteptare.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <ShowFormsQrButton appointmentId={done.appointmentId} size="md" />
                <HandOverButton patientId={done.patientId} appointmentId={done.appointmentId} />
              </div>
            </section>
            <NMDialogFooter>
              <NMDialogClose asChild>
                <NMButton type="button" variant="ghost">
                  Gata
                </NMButton>
              </NMDialogClose>
            </NMDialogFooter>
          </>
        ) : (
          <>
            <NMDialogHeader>
              <NMDialogTitle>Pacient sosit</NMDialogTitle>
              <NMDialogDescription>
                Pentru pacientul venit fără programare: îl programați acum și completează formularele la cabinet.
              </NMDialogDescription>
            </NMDialogHeader>

            <form onSubmit={submit} className="grid gap-4">
              <NMField label="Pacient">
                <PatientPicker
                  value={patient}
                  onChange={(next) => {
                    setPatient(next);
                    setConfirm(null);
                    setBusy(null);
                  }}
                />
              </NMField>

              {confirm && patient.kind === "new" && (
                <PatientMatchPrompt
                  message={confirm.message}
                  candidates={confirm.candidates}
                  chooseLabel="Da, e aceeași persoană"
                  pending={saving}
                  onChoose={(c) => {
                    setPatient({ kind: "chosen", patient: c });
                    setConfirm(null);
                    void book({ patientId: c.id });
                  }}
                  onNew={() => {
                    const input = patientInput(patient);
                    if (input && "firstName" in input) void book({ ...input, confirmedNew: true });
                  }}
                />
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <NMField label="Tip de vizită" htmlFor="walk-in-visit-type">
                  <NMSelect value={visitTypeId} onValueChange={(v) => { setVisitTypeId(v); setBusy(null); }}>
                    <NMSelectTrigger id="walk-in-visit-type" aria-label="Tip de vizită">
                      <NMSelectValue placeholder="Alegeți…" />
                    </NMSelectTrigger>
                    <NMSelectContent>
                      {visitTypes.map((v) => (
                        <NMSelectItem key={v.id} value={v.id}>
                          {v.name} · {v.durationMin} min
                        </NMSelectItem>
                      ))}
                    </NMSelectContent>
                  </NMSelect>
                </NMField>
                <NMField label="Medic" htmlFor="walk-in-physician">
                  <NMSelect value={effectivePhysicianId} onValueChange={(v) => { setPhysicianId(v); setBusy(null); }}>
                    <NMSelectTrigger id="walk-in-physician" aria-label="Medic">
                      <NMSelectValue placeholder="Alegeți…" />
                    </NMSelectTrigger>
                    <NMSelectContent>
                      {eligible.map((p) => (
                        <NMSelectItem key={p.id} value={p.id}>
                          {p.name}
                        </NMSelectItem>
                      ))}
                    </NMSelectContent>
                  </NMSelect>
                </NMField>
              </div>
              {visitType && eligible.length === 0 && (
                <p className="text-xs text-warning">Niciun medic cu specialitatea „{visitType.specialty}”.</p>
              )}

              {busy ? (
                <div role="alert" className="grid gap-3 border border-warning bg-warning-soft p-3">
                  <p className="text-sm">
                    {busy.length > 0
                      ? "Medicul este ocupat acum. Alegeți o oră liberă de azi:"
                      : "Medicul este ocupat acum și nu mai are ore libere azi. Alegeți alt medic."}
                  </p>
                  {busy.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {busy.map((s) => (
                        <NMButton
                          key={s.startsAt}
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={saving}
                          onClick={() => void book(patientInput(patient), s.startsAt)}
                        >
                          {hour(s.startsAt)}
                        </NMButton>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="font-mono text-sm">
                  <span className="text-muted-foreground uppercase tracking-[0.04em] text-xs">Ora · </span>
                  Acum, {hour(now)}
                </p>
              )}

              <NMDialogFooter>
                <NMDialogClose asChild>
                  <NMButton type="button" variant="ghost">
                    Renunță
                  </NMButton>
                </NMDialogClose>
                <NMButton type="submit" disabled={saving || Boolean(confirm && patient.kind === "new") || Boolean(busy)}>
                  {saving ? "Se programează…" : "Programează acum"}
                </NMButton>
              </NMDialogFooter>
            </form>
          </>
        )}
      </NMDialogContent>
    </NMDialog>
  );
}
