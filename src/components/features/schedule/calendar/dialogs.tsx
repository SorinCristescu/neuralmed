"use client";

import Link from "next/link";

import { callHref, LiveChip, useTeleconsultLive } from "@/components/features/telemedicine/live/TeleconsultLive";
import * as React from "react";
import { format, parseISO } from "date-fns";
import { ro } from "date-fns/locale";
import {
  CalendarDays,
  Clock,
  Phone,
  QrCode,
  Stethoscope,
  UserRound,
} from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  bookAppointment,
  cancelAppointment,
  confirmAppointment,
  rescheduleAppointment,
} from "@/features/schedule/server/actions";
import { AppointmentFormsSection } from "@/components/features/onboarding/AppointmentFormsSection";
import { Switch } from "@/components/ui/switch";
import type { PatientCandidate } from "@/features/patients/server/identity";
import { appNow, formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { useCalendar } from "./context";
import { ChannelIcon, VideoMark } from "./event-styles";
import { newPatientGap } from "@/components/features/patients/NewPatientFields";

import { eligiblePhysicians, patientInput, sameAsCandidate, type BookingPatientInput } from "./booking";
import { bookingWallTime } from "./helpers";
import { PatientMatchPrompt } from "@/components/features/patients/PatientMatchPrompt";
import { PatientPicker, type PatientChoice } from "./PatientPicker";
import { useConfirmationAlert } from "./use-now";
import {
  CHANNEL_LABEL_RO,
  STATUS_LABEL_RO,
  type CalendarAppointment,
} from "./types";

// Appointment dialogs (domain versions of big-calendar's add/edit/details):
// quick-book from the header or any 15-minute block, details with cancel,
// and reschedule (date/time/physician). Every mutation refreshes the fetched
// range; a double-booking CONFLICT surfaces the server's proposed
// alternatives (TASK-048).

function alternativesText(
  error: { message: string; alternatives?: { startsAt: string }[] } | undefined,
): string {
  if (!error) return "A apărut o eroare.";
  const alts = error.alternatives;
  if (!alts?.length) return error.message;
  // Server slots are instants: shown in Romania's time like the calendar.
  const list = alts.map((s) => formatAppTime(s.startsAt, "d MMM, HH:mm")).join(", ");
  return `${error.message} Libere: ${list}`;
}

function toDateInputValue(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

// ── Quick book ──────────────────────────────────────────────────────────────

export function QuickBookDialog({
  children,
  startDate,
  startTime,
}: {
  children: React.ReactNode;
  startDate?: Date;
  startTime?: { hour: number; minute: number };
}) {
  const { physicians, visitTypes, selectedPhysicianId, refresh } = useCalendar();

  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [patient, setPatient] = React.useState<PatientChoice>({ kind: "none" });
  // The server asked who this is (CONFIRM_PATIENT): the phone belongs to
  // someone else, or several records carry the name (spec #1, D2/D4).
  const [confirm, setConfirm] = React.useState<{
    message: string;
    candidates: PatientCandidate[];
  } | null>(null);
  const [sendForms, setSendForms] = React.useState(true);
  const [visitTypeId, setVisitTypeId] = React.useState(visitTypes[0]?.id ?? "");
  const [physicianId, setPhysicianId] = React.useState(
    selectedPhysicianId !== "all" ? selectedPhysicianId : (physicians[0]?.id ?? ""),
  );
  const [date, setDate] = React.useState(
    toDateInputValue(startDate ?? appNow()),
  );
  const [time, setTime] = React.useState(
    startTime
      ? `${String(startTime.hour).padStart(2, "0")}:${String(startTime.minute).padStart(2, "0")}`
      : "09:00",
  );

  // The clicked slot wins whenever the dialog re-opens from a new block
  // (reset in the open handler, not an effect).
  const onOpenChange = (next: boolean) => {
    if (next) {
      reset();
      if (startDate) setDate(toDateInputValue(startDate));
      if (startTime) {
        setTime(
          `${String(startTime.hour).padStart(2, "0")}:${String(startTime.minute).padStart(2, "0")}`,
        );
      }
      if (selectedPhysicianId !== "all") setPhysicianId(selectedPhysicianId);
    }
    setOpen(next);
  };

  const visitType = visitTypes.find((v) => v.id === visitTypeId);
  // Eligibility mirrors the slot engine: specialty match. The effective
  // selection is DERIVED so a visit-type change never leaves a stale,
  // ineligible physician selected.
  const eligible = eligiblePhysicians(physicians, visitType);
  const effectivePhysicianId = eligible.some((p) => p.id === physicianId)
    ? physicianId
    : (eligible[0]?.id ?? "");

  const reset = () => {
    setPatient({ kind: "none" });
    setConfirm(null);
    setSendForms(true);
  };

  const book = async (input: BookingPatientInput | null) => {
    const startsAt = bookingWallTime(date, time);
    if (!input) {
      notify.error(
        patient.kind === "new"
          ? (newPatientGap(patient.fields) ?? "Completați datele pacientului.")
          : "Alegeți pacientul sau adăugați un pacient nou.",
      );
      return;
    }
    if (!startsAt || !visitTypeId || !effectivePhysicianId) {
      notify.error("Completați tipul de vizită, medicul, data și ora.");
      return;
    }
    setSaving(true);
    try {
      const result = await bookAppointment({
        visitTypeId,
        physicianId: effectivePhysicianId,
        startsAt,
        patient: input,
        sendForms,
      });
      if (result.ok) {
        notify.success(result.notice ?? "Programarea a fost creată.");
        setOpen(false);
        reset();
        await refresh();
      } else if (result.error.code === "CONFIRM_PATIENT" && result.error.candidates) {
        setConfirm({ message: result.error.message, candidates: result.error.candidates });
      } else {
        notify.error(alternativesText(result.error));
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

      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Programare nouă</NMDialogTitle>
          <NMDialogDescription>
            Căutați pacientul în cabinet; dacă nu există, adăugați-l ca pacient nou.
          </NMDialogDescription>
        </NMDialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <span>Pacient</span>
            <PatientPicker
              value={patient}
              onChange={(next) => {
                setPatient(next);
                setConfirm(null);
              }}
            />
          </div>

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

          <div className="grid gap-1.5">
            <NMLabel id="qb-visit-type-label">
              Tip de vizită
            </NMLabel>
            <NMSelect value={visitTypeId} onValueChange={setVisitTypeId}>
              <NMSelectTrigger aria-labelledby="qb-visit-type-label">
                <NMSelectValue placeholder="Alegeți tipul de vizită" />
              </NMSelectTrigger>
              <NMSelectContent>
                {visitTypes.map((v) => (
                  <NMSelectItem key={v.id} value={v.id}>
                    {v.name} · {v.durationMin} min{v.modality === "video" ? " · video" : ""}
                  </NMSelectItem>
                ))}
              </NMSelectContent>
            </NMSelect>
          </div>

          <div className="grid gap-1.5">
            <NMLabel id="qb-physician-label">
              Medic
            </NMLabel>
            <NMSelect value={effectivePhysicianId} onValueChange={setPhysicianId}>
              <NMSelectTrigger aria-labelledby="qb-physician-label">
                <NMSelectValue placeholder="Alegeți medicul" />
              </NMSelectTrigger>
              <NMSelectContent>
                {eligible.map((p) => (
                  <NMSelectItem key={p.id} value={p.id}>
                    {p.name}
                  </NMSelectItem>
                ))}
              </NMSelectContent>
            </NMSelect>
            {visitType && eligible.length === 0 && (
              <p className="text-xs text-warning">
                Niciun medic cu specialitatea „{visitType.specialty}”.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <NMLabel htmlFor="qb-date">
                Data
              </NMLabel>
              <NMInput
                id="qb-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <NMLabel htmlFor="qb-time">
                Ora
              </NMLabel>
              <NMInput
                id="qb-time"
                type="time"
                step={900}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="grid gap-0.5">
              <NMLabel htmlFor="qb-send-forms">
                Trimite formularele
              </NMLabel>
              <p className="text-xs text-muted-foreground">
                Pacientul primește linkul pe email. Oprit, le completează la cabinet.
              </p>
            </div>
            <Switch id="qb-send-forms" checked={sendForms} onCheckedChange={setSendForms} />
          </div>

          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={saving || Boolean(confirm && patient.kind === "new")}
              hint="Programarea apare în calendar; pacientul primește confirmarea pe e-mail, dacă are adresă"
              disabledHint={saving ? "Se salvează…" : "Răspundeți întâi: e aceeași persoană?"}
            >
              {saving ? "Se salvează…" : "Programează"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

// ── Reschedule ──────────────────────────────────────────────────────────────

function RescheduleDialog({
  appointment,
  children,
  onDone,
}: {
  appointment: CalendarAppointment;
  children: React.ReactNode;
  onDone: () => void;
}) {
  const { physicians, refresh } = useCalendar();
  const start = parseISO(appointment.startsAt);

  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [date, setDate] = React.useState(toDateInputValue(start));
  const [time, setTime] = React.useState(format(start, "HH:mm"));
  const [physicianId, setPhysicianId] = React.useState(appointment.physician.id);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const startsAt = bookingWallTime(date, time);
    if (!startsAt) {
      notify.error("Data sau ora este invalidă.");
      return;
    }
    setSaving(true);
    try {
      const result = await rescheduleAppointment({
        appointmentId: appointment.id,
        startsAt,
        physicianId:
          physicianId !== appointment.physician.id ? physicianId : undefined,
      });
      if (result.ok) {
        notify.success("Programarea a fost mutată.");
        setOpen(false);
        onDone();
        await refresh();
      } else {
        notify.error(alternativesText(result.error));
      }
    } catch {
      notify.error("Mutarea a eșuat — verificați conexiunea.");
    } finally {
      setSaving(false);
    }
  };

  // Same-specialty colleagues only (mirrors the slot engine's eligibility).
  // The current physician stays selectable even when suspended (the move
  // keeps them); a suspended colleague is never a target (#178).
  const eligible = physicians.filter(
    (p) =>
      p.id === appointment.physician.id ||
      (!p.suspended &&
        p.specialty === physicians.find((x) => x.id === appointment.physician.id)?.specialty),
  );

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>{children}</NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Mută programarea</NMDialogTitle>
          <NMDialogDescription>{appointment.patientName}</NMDialogDescription>
        </NMDialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <NMLabel htmlFor="rs-date">
                Data
              </NMLabel>
              <NMInput
                id="rs-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <NMLabel htmlFor="rs-time">
                Ora
              </NMLabel>
              <NMInput
                id="rs-time"
                type="time"
                step={900}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </div>
          </div>

          {eligible.length > 1 && (
            <div className="grid gap-1.5">
              <NMLabel id="rs-physician-label">
                Medic
              </NMLabel>
              <NMSelect value={physicianId} onValueChange={setPhysicianId}>
                <NMSelectTrigger aria-labelledby="rs-physician-label">
                  <NMSelectValue />
                </NMSelectTrigger>
                <NMSelectContent>
                  {eligible.map((p) => (
                    <NMSelectItem key={p.id} value={p.id}>
                      {p.name}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </div>
          )}

          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={saving}
              hint="Programarea trece la ora aleasă; pacientul primește un e-mail, dacă are adresă"
            >
              {saving ? "Se salvează…" : "Mută"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

// ── Details ─────────────────────────────────────────────────────────────────

export function AppointmentDetailsDialog({
  appointment,
  children,
}: {
  appointment: CalendarAppointment;
  children: React.ReactNode;
}) {
  const { refresh, focusedAppointmentId, clearFocus } = useCalendar();

  // Opened by a link (?appointment=) as well as by a click.
  const [openState, setOpen] = React.useState(false);
  const linked = focusedAppointmentId === appointment.id;
  const open = openState || linked;
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const alert = useConfirmationAlert(appointment);

  const start = parseISO(appointment.startsAt);
  const end = parseISO(appointment.endsAt);
  // A missed appointment is decided too, even in the minutes before the
  // mark-no-shows job flips its status: no confirm, cancel or move.
  const finished =
    appointment.status === "completed" ||
    appointment.status === "no_show" ||
    alert === "missed";

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setConfirmCancel(false);
      if (linked) clearFocus();
    }
  };

  // The patient confirmed on the phone, or is already at the desk: the alert
  // stops because the appointment is no longer "booked".
  const confirm = async () => {
    setConfirming(true);
    try {
      const result = await confirmAppointment({ appointmentId: appointment.id });
      if (result.ok) {
        notify.success("Programarea a fost confirmată.");
        onOpenChange(false);
        await refresh();
      } else {
        notify.error(result.error.message);
      }
    } catch {
      notify.error("Confirmarea a eșuat — verificați conexiunea.");
    } finally {
      setConfirming(false);
    }
  };

  const cancel = async () => {
    if (!confirmCancel) {
      setConfirmCancel(true);
      return;
    }
    setCancelling(true);
    try {
      const result = await cancelAppointment({ appointmentId: appointment.id });
      if (result.ok) {
        notify.success("Programarea a fost anulată.");
        onOpenChange(false);
        await refresh();
      } else {
        notify.error(result.error.message);
      }
    } catch {
      notify.error("Anularea a eșuat — verificați conexiunea.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogTrigger asChild>{children}</NMDialogTrigger>

      {/* data-doc: anchors for the Documentație screenshots (scripts/docs). */}
      <NMDialogContent className="sm:w-full sm:max-w-xl" data-doc="dialog-programare">
        <NMDialogHeader>
          <NMDialogTitle>{appointment.patientName}</NMDialogTitle>
          <NMDialogDescription className="flex items-center gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.04em]">
              {STATUS_LABEL_RO[appointment.status]}
            </span>
            <span aria-hidden>·</span>
            <span className="flex items-center gap-1">
              <ChannelIcon channel={appointment.channel} className="size-3.5" />
              {CHANNEL_LABEL_RO[appointment.channel]}
            </span>
            {appointment.modality === "video" && (
              <>
                <span aria-hidden>·</span>
                <span className="flex items-center gap-1 text-primary-strong" data-doc="marcaj-teleconsultatie">
                  <VideoMark modality="video" className="size-3.5" />
                  Teleconsultație
                </span>
              </>
            )}
          </NMDialogDescription>
        </NMDialogHeader>

        {alert && (
          <div
            role="status"
            data-doc="banner-alerta"
            className={
              alert === "call"
                ? "nm-confirm-call border px-3 py-2 text-sm"
                : "nm-confirm-missed border px-3 py-2 text-sm"
            }
          >
            {alert === "call"
              ? "Programare neconfirmată care începe în curând — sunați pacientul pentru confirmare."
              : "Ora programării a trecut și pacientul nu s-a prezentat."}
          </div>
        )}

        {/* A Teleconsultație inside its window (#253): its doctor enters from
            here (Q-C8); everyone else sees the live state only (Q-D3). */}
        {appointment.modality === "video" && appointment.status !== "cancelled" && (
          <TeleconsultDialogLive appointmentId={appointment.id} />
        )}

        <div className="space-y-4">
          <div className="flex items-start gap-2">
            <Phone className="mt-1 size-4 shrink-0" />
            <div>
              <p>Telefon pacient</p>
              {appointment.patientPhone ? (
                <Hint text="Sunați pacientul de pe acest dispozitiv" side="right">
                  <a
                    data-doc="telefon-pacient"
                    href={`tel:${appointment.patientPhone}`}
                    className="font-mono text-sm text-primary underline underline-offset-4"
                  >
                    {appointment.patientPhone}
                  </a>
                </Hint>
              ) : (
                <p className="text-sm text-muted-foreground">Fără număr în fișă</p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2">
            <UserRound className="mt-1 size-4 shrink-0" />
            <div>
              <p>Medic</p>
              <p className="text-sm text-muted-foreground">
                {appointment.physician.name}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Stethoscope className="mt-1 size-4 shrink-0" />
            <div>
              <p>Tip de vizită</p>
              <p className="text-sm text-muted-foreground">
                {appointment.visitTypeName}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <CalendarDays className="mt-1 size-4 shrink-0" />
            <div>
              <p>Data</p>
              <p className="text-sm capitalize text-muted-foreground" data-doc="data-programare">
                {format(start, "EEEE, d MMMM yyyy", { locale: ro })}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Clock className="mt-1 size-4 shrink-0" />
            <div>
              <p>Interval</p>
              <p className="font-mono text-sm text-muted-foreground" data-doc="interval-programare">
                {format(start, "HH:mm")} – {format(end, "HH:mm")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Phone className="mt-1 size-4 shrink-0" />
            <div>
              <p>Canal</p>
              <p className="text-sm text-muted-foreground">
                {CHANNEL_LABEL_RO[appointment.channel]}
              </p>
            </div>
          </div>

          {/* The forms (#106): done ones with their date, or the code (plan
              Pas 6, for the cabinet's tablet or the phone) and what is still
              missing, or a success line when nothing was assigned. */}
          {!finished && appointment.status !== "cancelled" && (
            <div className="flex items-start gap-2">
              <QrCode className="mt-1 size-4 shrink-0" />
              <div className="grid gap-1.5">
                <p>Formulare</p>
                <AppointmentFormsSection appointmentId={appointment.id} />
              </div>
            </div>
          )}
        </div>

        {!finished && (
          <NMDialogFooter close={false}>
            {/* Left-aligned, apart from the cancel / move pair: confirming is
                the reception's everyday action, the other two are changes.
                No „Închide” here: the X closes, the row stays actions. */}
            {appointment.status === "booked" && (
              <NMButton
                type="button"
                className="sm:mr-auto"
                data-doc="buton-confirma"
                disabled={confirming}
                onClick={confirm}
                hint="Marcați că pacientul a confirmat sau a venit la recepție"
              >
                {confirming ? "Se confirmă…" : "Confirmă"}
              </NMButton>
            )}
            <NMButton
              type="button"
              variant="ghost"
              className="text-destructive hover:text-white"
              data-doc="buton-anuleaza"
              disabled={cancelling}
              onClick={cancel}
              hint={
                confirmCancel
                  ? "Apăsați din nou ca să anulați; nu se poate reveni"
                  : "Ora se eliberează; pacientul primește un e-mail, dacă are adresă"
              }
            >
              {cancelling
                ? "Se anulează…"
                : confirmCancel
                  ? "Sigur anulați?"
                  : "Anulează programarea"}
            </NMButton>
            <RescheduleDialog
              appointment={appointment}
              onDone={() => onOpenChange(false)}
            >
              <NMButton
                type="button"
                data-doc="buton-muta"
                hint="Alegeți altă zi, oră sau alt medic"
              >
                Mută
              </NMButton>
            </RescheduleDialog>
          </NMDialogFooter>
        )}
      </NMDialogContent>
    </NMDialog>
  );
}

function TeleconsultDialogLive({ appointmentId }: { appointmentId: string }) {
  const live = useTeleconsultLive(appointmentId);
  if (!live) return null;
  const { item, now } = live;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {item.mine && item.state !== "ended" && (
        <Link
          href={callHref(item)}
          className="inline-flex items-center justify-center gap-2 bg-primary px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary-foreground hover:bg-primary-strong"
          data-doc="intra-in-apel"
        >
          <VideoMark modality="video" className="size-4" />
          Intră în apel
        </Link>
      )}
      <LiveChip item={item} now={now} />
    </div>
  );
}
