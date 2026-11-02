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
import { registerDirectArrival } from "@/features/schedule/server/actions";
import type { CalendarPhysician, CalendarVisitType } from "@/features/schedule/server/appointments";
import type { Slot } from "@/features/schedule/server/slots";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";

import { newPatientGap } from "@/components/features/patients/NewPatientFields";

import { eligiblePhysicians, patientInput, sameAsCandidate, type BookingPatientInput } from "./calendar/booking";
import { PatientPicker, type PatientChoice } from "./calendar/PatientPicker";

// «Pacient sosit» (spec #1, D7; ticket #10): a patient Venit direct, with no
// appointment. The same patient form as «Programare nouă», without a date
// or an hour: the appointment is now, on the Canal «direct». Once booked, the
// dialog turns into the forms on the spot — the QR or a tablet — because the
// patient is standing at the desk and nothing is sent to their phone.

type Done = { appointmentId: string; patientId: string; patientName: string; at: string; physician: string };

const hour = (iso: string | Date) => formatAppTime(iso, "HH:mm");
const LABEL = "font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground";

function nameOf(choice: PatientChoice): string {
  if (choice.kind === "chosen") return choice.patient.fullName;
  if (choice.kind === "new") return `${choice.fields.firstName} ${choice.fields.familyName}`.trim();
  return "";
}

export function DirectArrivalDialog({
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
  // The physician is busy now: the server's message and today's free hours.
  const [busy, setBusy] = React.useState<{ message: string; slots: Slot[] } | null>(null);
  const [done, setDone] = React.useState<Done | null>(null);
  // Venit direct is in the cabinet: never a Teleconsultație (#252).
  const officeTypes = visitTypes.filter((v) => v.modality !== "video");
  const [visitTypeId, setVisitTypeId] = React.useState(officeTypes[0]?.id ?? "");
  const [physicianId, setPhysicianId] = React.useState(defaultPhysicianId ?? physicians[0]?.id ?? "");

  const visitType = officeTypes.find((v) => v.id === visitTypeId);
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
          ? (newPatientGap(patient.fields) ?? "Completați datele pacientului.")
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
      const result = await registerDirectArrival({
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
        setBusy({ message: result.error.message, slots: result.error.alternatives ?? [] });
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
              <NMDialogTitle>Programarea a fost creată</NMDialogTitle>
              <NMDialogDescription>
                {[done.patientName, `azi, ${hour(done.at)}`, done.physician].filter(Boolean).join(" · ")}
              </NMDialogDescription>
            </NMDialogHeader>
            <section aria-labelledby="direct-arrival-forms" className="grid border border-border">
              <div className="grid gap-1 border-b border-border-muted bg-surface-card px-4 py-3">
                <h3 id="direct-arrival-forms" className={LABEL}>
                  Formularele, la cabinet
                </h3>
                <p className="text-sm text-muted-foreground">
                  Pacientului nu i se trimite nimic. Le completează în sala de așteptare.
                </p>
              </div>
              <div className="grid gap-2 px-4 py-4">
                <p className="text-sm">Pe telefonul pacientului</p>
                <div>
                  <ShowFormsQrButton appointmentId={done.appointmentId} size="md" />
                </div>
              </div>
              <div className="grid gap-2 border-t border-border-muted px-4 py-4">
                <p className="text-sm">Pe tableta de la recepție</p>
                <HandOverButton patientId={done.patientId} appointmentId={done.appointmentId} />
              </div>
            </section>
            <NMDialogFooter close={false}>
              <NMDialogClose asChild>
                <NMButton
                  type="button"
                  variant="ghost"
                  hint="Închide fereastra; pacientul rămâne în lista de azi"
                >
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
                Pacientul e la recepție: îl programați acum, iar formularele le completează la cabinet.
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
                    const input = sameAsCandidate(patient, c.id);
                    setPatient({ kind: "chosen", patient: c });
                    setConfirm(null);
                    void book(input);
                  }}
                  onNew={() => {
                    const input = patientInput(patient);
                    if (input && "firstName" in input) void book({ ...input, confirmedNew: true });
                  }}
                />
              )}

              <div className="grid gap-4">
                <NMField label="Tip de vizită" htmlFor="direct-arrival-visit-type">
                  <NMSelect value={visitTypeId} onValueChange={(v) => { setVisitTypeId(v); setBusy(null); }}>
                    <NMSelectTrigger id="direct-arrival-visit-type" aria-label="Tip de vizită">
                      <NMSelectValue placeholder="Alegeți…" />
                    </NMSelectTrigger>
                    <NMSelectContent>
                      {officeTypes.map((v) => (
                        <NMSelectItem key={v.id} value={v.id}>
                          {v.name} · {v.durationMin} min
                        </NMSelectItem>
                      ))}
                    </NMSelectContent>
                  </NMSelect>
                </NMField>
                <NMField label="Medic" htmlFor="direct-arrival-physician">
                  <NMSelect value={effectivePhysicianId} onValueChange={(v) => { setPhysicianId(v); setBusy(null); }}>
                    <NMSelectTrigger id="direct-arrival-physician" aria-label="Medic">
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
                <div role="alert" className="grid gap-3 border border-warning bg-warning-soft p-4">
                  <div className="grid gap-1">
                    <p className="text-sm font-medium">{busy.message}</p>
                    <p className="text-sm text-foreground/80">
                      {busy.slots.length > 0
                        ? "Alegeți o oră liberă de azi; programarea se face pe ora aleasă."
                        : "Nu mai are ore libere azi. Alegeți alt medic sau programați din calendar, pe altă zi."}
                    </p>
                  </div>
                  {busy.slots.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {busy.slots.map((s) => (
                        <NMButton
                          key={s.startsAt}
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="tabular-nums"
                          disabled={saving}
                          hint="Programează pacientul azi la această oră"
                          onClick={() => void book(patientInput(patient), s.startsAt)}
                        >
                          {hour(s.startsAt)}
                        </NMButton>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-baseline justify-between gap-3 border-y border-border-muted py-3">
                  <span className={LABEL}>Ora</span>
                  <span className="font-mono text-sm tabular-nums">Acum, {hour(now)}</span>
                </div>
              )}

              <NMDialogFooter closeDisabled={saving}>
                <NMButton
                  type="submit"
                  disabled={saving || Boolean(confirm && patient.kind === "new") || Boolean(busy)}
                  hint="Pacientul intră acum în lista de azi; formularele le completează la cabinet"
                  disabledHint={
                    saving
                      ? "Se programează…"
                      : busy
                        ? "Medicul nu e liber acum; alegeți mai sus o oră de azi"
                        : "Răspundeți întâi: e aceeași persoană?"
                  }
                >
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
