"use client";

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

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bookAppointment,
  cancelAppointment,
  confirmAppointment,
  rescheduleAppointment,
} from "@/features/schedule/server/actions";
import { ShowFormsQrButton } from "@/components/features/onboarding/ShowFormsQrButton";
import { Switch } from "@/components/ui/switch";
import type { PatientCandidate } from "@/features/patients/server/matching";
import { appNow, formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { useCalendar } from "./context";
import { ChannelIcon } from "./event-styles";
import { bookingWallTime } from "./helpers";
import { describePatient, PatientPicker, type PatientChoice } from "./PatientPicker";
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
    reason: "same-phone" | "ambiguous";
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
  const eligible = visitType
    ? physicians.filter((p) => p.specialty === visitType.specialty)
    : physicians;
  const effectivePhysicianId = eligible.some((p) => p.id === physicianId)
    ? physicianId
    : (eligible[0]?.id ?? "");

  const reset = () => {
    setPatient({ kind: "none" });
    setConfirm(null);
    setSendForms(true);
  };

  const book = async (who: BookingWho) => {
    const startsAt = bookingWallTime(date, time);
    if (!who) {
      notify.error(
        patient.kind === "new"
          ? "Completați prenumele, numele și telefonul pacientului."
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
        patient: who,
        sendForms,
      });
      if (result.ok) {
        notify.success("Programarea a fost creată.");
        setOpen(false);
        reset();
        await refresh();
      } else if (result.error.code === "CONFIRM_PATIENT" && result.error.candidates) {
        setConfirm({ reason: result.error.reason ?? "same-phone", candidates: result.error.candidates });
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
    void book(bookingWho(patient));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Programare nouă</DialogTitle>
          <DialogDescription>
            Căutați pacientul în cabinet; dacă nu există, adăugați-l ca pacient nou.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Pacient</span>
            <PatientPicker
              value={patient}
              onChange={(next) => {
                setPatient(next);
                setConfirm(null);
              }}
            />
          </div>

          {confirm && patient.kind === "new" && (
            <div role="alert" className="grid gap-3 border border-warning bg-warning-soft p-3">
              <div className="grid gap-1">
                <p className="text-sm font-medium">E aceeași persoană?</p>
                <p className="text-sm text-muted-foreground">
                  {confirm.reason === "same-phone"
                    ? "Pe acest număr există deja:"
                    : "Mai mulți pacienți au acest nume pe acest număr:"}
                </p>
              </div>
              <ul className="grid gap-2">
                {confirm.candidates.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{c.fullName}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {describePatient(c)}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => {
                        setPatient({ kind: "chosen", patient: c });
                        setConfirm(null);
                        void book({ patientId: c.id });
                      }}
                    >
                      Da, e aceeași persoană
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                className="justify-self-start"
                onClick={() => {
                  const who = bookingWho(patient);
                  if (who && "firstName" in who) void book({ ...who, confirmedNew: true });
                }}
              >
                Nu, pacient nou pe același număr
              </Button>
            </div>
          )}

          <div className="grid gap-1.5">
            <label className="text-sm font-medium" id="qb-visit-type-label">
              Tip de vizită
            </label>
            <Select value={visitTypeId} onValueChange={setVisitTypeId}>
              <SelectTrigger aria-labelledby="qb-visit-type-label">
                <SelectValue placeholder="Alegeți tipul de vizită" />
              </SelectTrigger>
              <SelectContent>
                {visitTypes.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name} · {v.durationMin} min
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <label className="text-sm font-medium" id="qb-physician-label">
              Medic
            </label>
            <Select value={effectivePhysicianId} onValueChange={setPhysicianId}>
              <SelectTrigger aria-labelledby="qb-physician-label">
                <SelectValue placeholder="Alegeți medicul" />
              </SelectTrigger>
              <SelectContent>
                {eligible.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {visitType && eligible.length === 0 && (
              <p className="text-xs text-warning">
                Niciun medic cu specialitatea „{visitType.specialty}”.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <label htmlFor="qb-date" className="text-sm font-medium">
                Data
              </label>
              <Input
                id="qb-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="qb-time" className="text-sm font-medium">
                Ora
              </label>
              <Input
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
              <label htmlFor="qb-send-forms" className="text-sm font-medium">
                Trimite formularele
              </label>
              <p className="text-xs text-muted-foreground">
                Pacientul primește linkul pe WhatsApp sau email. Oprit, le completează la cabinet.
              </p>
            </div>
            <Switch id="qb-send-forms" checked={sendForms} onCheckedChange={setSendForms} />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Renunță
              </Button>
            </DialogClose>
            <Button type="submit" disabled={saving || Boolean(confirm && patient.kind === "new")}>
              {saving ? "Se salvează…" : "Programează"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type BookingWho = Parameters<typeof bookAppointment>[0]["patient"] | null;

/** What the booking action gets for the picker's state, or null when incomplete. */
function bookingWho(choice: PatientChoice): BookingWho {
  if (choice.kind === "chosen") return { patientId: choice.patient.id };
  if (choice.kind !== "new") return null;
  const f = choice.fields;
  if (!f.firstName.trim() || !f.familyName.trim() || !f.phone.trim()) return null;
  return {
    firstName: f.firstName.trim(),
    familyName: f.familyName.trim(),
    phone: f.phone.trim(),
    email: f.email.trim() || null,
    cnp: f.cnp.trim() || null,
    dateOfBirth: f.dateOfBirth || null,
  };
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
  const eligible = physicians.filter(
    (p) =>
      p.id === appointment.physician.id ||
      p.specialty ===
        physicians.find((x) => x.id === appointment.physician.id)?.specialty,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Mută programarea</DialogTitle>
          <DialogDescription>{appointment.patientName}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <label htmlFor="rs-date" className="text-sm font-medium">
                Data
              </label>
              <Input
                id="rs-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="rs-time" className="text-sm font-medium">
                Ora
              </label>
              <Input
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
              <label className="text-sm font-medium" id="rs-physician-label">
                Medic
              </label>
              <Select value={physicianId} onValueChange={setPhysicianId}>
                <SelectTrigger aria-labelledby="rs-physician-label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {eligible.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Renunță
              </Button>
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {saving ? "Se salvează…" : "Mută"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>

      {/* data-doc: anchors for the Documentație screenshots (scripts/docs). */}
      <DialogContent className="sm:max-w-xl" data-doc="dialog-programare">
        <DialogHeader>
          <DialogTitle>{appointment.patientName}</DialogTitle>
          <DialogDescription className="flex items-center gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.04em]">
              {STATUS_LABEL_RO[appointment.status]}
            </span>
            <span aria-hidden>·</span>
            <span className="flex items-center gap-1">
              <ChannelIcon channel={appointment.channel} className="size-3.5" />
              {CHANNEL_LABEL_RO[appointment.channel]}
            </span>
          </DialogDescription>
        </DialogHeader>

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

        <div className="space-y-4">
          <div className="flex items-start gap-2">
            <Phone className="mt-1 size-4 shrink-0" />
            <div>
              <p className="text-sm font-medium">Telefon pacient</p>
              {appointment.patientPhone ? (
                <a
                  data-doc="telefon-pacient"
                  href={`tel:${appointment.patientPhone}`}
                  className="font-mono text-sm text-primary underline underline-offset-4"
                >
                  {appointment.patientPhone}
                </a>
              ) : (
                <p className="text-sm text-muted-foreground">Fără număr în fișă</p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2">
            <UserRound className="mt-1 size-4 shrink-0" />
            <div>
              <p className="text-sm font-medium">Medic</p>
              <p className="text-sm text-muted-foreground">
                {appointment.physician.name}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Stethoscope className="mt-1 size-4 shrink-0" />
            <div>
              <p className="text-sm font-medium">Tip de vizită</p>
              <p className="text-sm text-muted-foreground">
                {appointment.visitTypeName}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <CalendarDays className="mt-1 size-4 shrink-0" />
            <div>
              <p className="text-sm font-medium">Data</p>
              <p className="text-sm capitalize text-muted-foreground" data-doc="data-programare">
                {format(start, "EEEE, d MMMM yyyy", { locale: ro })}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Clock className="mt-1 size-4 shrink-0" />
            <div>
              <p className="text-sm font-medium">Interval</p>
              <p className="font-mono text-sm text-muted-foreground" data-doc="interval-programare">
                {format(start, "HH:mm")} – {format(end, "HH:mm")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Phone className="mt-1 size-4 shrink-0" />
            <div>
              <p className="text-sm font-medium">Canal</p>
              <p className="text-sm text-muted-foreground">
                {CHANNEL_LABEL_RO[appointment.channel]}
              </p>
            </div>
          </div>

          {/* Plan Pas 6: the patient is at the desk and has forms to fill.
              The code opens them on the cabinet's tablet or on the phone;
              the server says when there is nothing to fill. */}
          {!finished && appointment.status !== "cancelled" && (
            <div className="flex items-start gap-2">
              <QrCode className="mt-1 size-4 shrink-0" />
              <div className="grid gap-1.5">
                <p className="text-sm font-medium">Formulare</p>
                <ShowFormsQrButton appointmentId={appointment.id} />
              </div>
            </div>
          )}
        </div>

        {!finished && (
          <DialogFooter className="gap-2">
            {/* Left-aligned, apart from the cancel / move pair: confirming is
                the reception's everyday action, the other two are changes. */}
            {appointment.status === "booked" && (
              <Button
                type="button"
                className="sm:mr-auto"
                data-doc="buton-confirma"
                disabled={confirming}
                onClick={confirm}
                title="Pacientul a confirmat sau este la recepție"
              >
                {confirming ? "Se confirmă…" : "Confirmă"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              data-doc="buton-anuleaza"
              disabled={cancelling}
              onClick={cancel}
            >
              {cancelling
                ? "Se anulează…"
                : confirmCancel
                  ? "Sigur anulați?"
                  : "Anulează programarea"}
            </Button>
            <RescheduleDialog
              appointment={appointment}
              onDone={() => onOpenChange(false)}
            >
              <Button type="button" data-doc="buton-muta">
                Mută
              </Button>
            </RescheduleDialog>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
