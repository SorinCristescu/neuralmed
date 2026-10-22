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
import { notify } from "@/lib/toast";
import { useCalendar } from "./context";
import { ChannelIcon } from "./event-styles";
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
  const list = alts
    .map((s) =>
      new Date(s.startsAt).toLocaleString("ro-RO", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    )
    .join(", ");
  return `${error.message} Libere: ${list}`;
}

function toDateInputValue(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function combineDateTime(dateStr: string, timeStr: string): Date | null {
  if (!dateStr || !timeStr) return null;
  const combined = new Date(`${dateStr}T${timeStr}`);
  return Number.isNaN(combined.getTime()) ? null : combined;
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
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [visitTypeId, setVisitTypeId] = React.useState(visitTypes[0]?.id ?? "");
  const [physicianId, setPhysicianId] = React.useState(
    selectedPhysicianId !== "all" ? selectedPhysicianId : (physicians[0]?.id ?? ""),
  );
  const [date, setDate] = React.useState(
    toDateInputValue(startDate ?? new Date()),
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const startsAt = combineDateTime(date, time);
    if (
      !startsAt ||
      !visitTypeId ||
      !effectivePhysicianId ||
      !name.trim() ||
      !phone.trim()
    ) {
      notify.error("Completați pacientul, tipul de vizită, medicul și ora.");
      return;
    }
    setSaving(true);
    try {
      const result = await bookAppointment({
        visitTypeId,
        physicianId: effectivePhysicianId,
        startsAt: startsAt.toISOString(),
        patient: { name: name.trim(), phone: phone.trim() },
      });
      if (result.ok) {
        notify.success("Programarea a fost creată.");
        setOpen(false);
        setName("");
        setPhone("");
        await refresh();
      } else {
        notify.error(alternativesText(result.error));
      }
    } catch {
      notify.error("Programarea nu a putut fi creată — verificați conexiunea.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Programare nouă</DialogTitle>
          <DialogDescription>
            Pacient nou sau existent — îl regăsim după numărul de telefon.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <label htmlFor="qb-name" className="text-sm font-medium">
              Nume pacient
            </label>
            <Input
              id="qb-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ion Popescu"
              autoComplete="off"
            />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="qb-phone" className="text-sm font-medium">
              Telefon
            </label>
            <Input
              id="qb-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="07xx xxx xxx"
              inputMode="tel"
              autoComplete="off"
            />
          </div>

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

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Renunță
              </Button>
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {saving ? "Se salvează…" : "Programează"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
    const startsAt = combineDateTime(date, time);
    if (!startsAt) {
      notify.error("Data sau ora este invalidă.");
      return;
    }
    setSaving(true);
    try {
      const result = await rescheduleAppointment({
        appointmentId: appointment.id,
        startsAt: startsAt.toISOString(),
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
