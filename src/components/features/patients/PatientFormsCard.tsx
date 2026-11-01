"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { HandOverButton } from "@/components/features/kiosk/HandOverButton";
import { ShowFormsQrButton } from "@/components/features/onboarding/ShowFormsQrButton";
import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { resendFormsLink } from "@/features/onboarding/server/patient-forms-actions";
import type { PatientFormItem, PatientFormsAppointment } from "@/features/onboarding/server/patient-forms";
import { MAX_SEND_ATTEMPTS, SEND_ERROR_TEXT } from "@/features/onboarding/send-attempts";
import { notify } from "@/lib/toast";

// Formulare și consimțăminte → «Formulare»: per appointment, what the patient
// was asked to fill in, what is done and how, and what happened to the link.

const TZ = "Europe/Bucharest";
const when = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });
const day = (iso: string) => new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: TZ });

const DONE_HOW: Record<string, string> = {
  link: "Completat online",
  kiosk: "Completat pe tabletă",
  staff_assisted: "Completat la cabinet, cu recepția",
  paper: "Semnat pe hârtie",
  verbal: "Acord verbal",
  portal: "Completat în portal",
};
const CHANNEL: Record<string, string> = { email: "email", whatsapp: "WhatsApp" };

export function formStatus(f: PatientFormItem): { label: string; tone: "done" | "todo" | "muted" } {
  if (f.status === "completed") {
    return { label: `${DONE_HOW[f.channel ?? ""] ?? "Completat"}${f.completedAt ? ` · ${day(f.completedAt)}` : ""}`, tone: "done" };
  }
  if (f.status === "waived") return { label: "Renunțat", tone: "muted" };
  if (f.status === "expired") return { label: "Expirat", tone: "muted" };
  if (f.inOfficeOnly) return { label: "Se semnează la cabinet", tone: "todo" };
  return { label: f.status === "in_progress" ? "Început" : "De completat", tone: "todo" };
}

/** The job gave up on the link (#74): Recepția has to resend it by hand. */
export function invitationFailed(a: PatientFormsAppointment): boolean {
  const inv = a.invitation;
  return Boolean(
    inv &&
      !inv.sentAt &&
      inv.sendFailedAt &&
      (inv.hasEmail || inv.hasPhone) &&
      (inv.status === "sent" || inv.status === "opened"),
  );
}

export function invitationLine(a: PatientFormsAppointment): string {
  const inv = a.invitation;
  if (!inv) return "Fără link: nu e nimic de completat online.";
  if (inv.status === "revoked") return "Pacientul a ales să completeze la cabinet.";
  if (inv.status === "completed") return "Tot ce era online a fost completat.";
  // Made only for the front desk's QR (form-qr.ts): nothing to send it to.
  if (!inv.sentAt && !inv.hasEmail && !inv.hasPhone) {
    return "Fără telefon sau email: formularele se completează la cabinet, cu codul QR sau pe tabletă.";
  }
  if (!inv.sentAt && inv.lastSendError) {
    const why = SEND_ERROR_TEXT[inv.lastSendError] ?? SEND_ERROR_TEXT.not_sent;
    if (inv.sendFailedAt) {
      const last = inv.lastSendAttemptAt ? ` (ultima ${when(inv.lastSendAttemptAt)})` : "";
      return `Linkul nu a putut fi trimis după ${inv.sendAttempts} încercări${last}: ${why} Nu se mai reîncearcă automat: retrimiteți-l manual.`;
    }
    return `Linkul nu a plecat: ${why} Încercarea ${inv.sendAttempts} din ${MAX_SEND_ATTEMPTS}; se reîncearcă automat.`;
  }
  if (!inv.sentAt) return "Linkul nu a fost trimis încă (pleacă automat, după regulile cabinetului).";
  const via = inv.channels.map((c) => CHANNEL[c] ?? c).join(" și ") || "—";
  return `Link trimis pe ${via} · ${when(inv.sentAt)}${inv.openedAt ? ` · deschis ${when(inv.openedAt)}` : " · nedeschis încă"}`;
}

export function PatientFormsCard({ patientId, rows }: { patientId: string; rows: PatientFormsAppointment[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);

  async function resend(invitationId: string) {
    setBusy(invitationId);
    try {
      const r = await resendFormsLink({ patientId, invitationId });
      if (!r.ok) return void notify.error(r.message);
      notify.success(`Linkul a plecat din nou pe ${r.channels.map((c) => CHANNEL[c] ?? c).join(" și ")}. Și linkul trimis înainte funcționează în continuare.`);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="grid gap-3" data-doc="sectiune-formulare-pacient">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Formulare</h2>
      {rows.length === 0 ? (
        <p className="border border-dashed border-border-muted p-4 font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Niciun formular cerut pentru programările recente sau viitoare.
        </p>
      ) : (
        <ul className="grid gap-3">
          {rows.map((a) => {
            const pending = a.forms.filter((f) => f.status === "pending" || f.status === "in_progress");
            const online = pending.some((f) => !f.inOfficeOnly);
            const canResend =
              online && a.invitation && (a.invitation.status === "sent" || a.invitation.status === "opened");
            const failed = invitationFailed(a);
            return (
              <li key={a.appointmentId} className="grid gap-3 border border-border-muted bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="grid gap-0.5">
                    <p className="text-sm font-medium">
                      Programarea din {when(a.startsAt)}
                      {a.visitTypeName ? ` · ${a.visitTypeName}` : ""}
                      {a.appointmentStatus === "cancelled" ? " · anulată" : ""}
                    </p>
                    <p
                      className={`font-mono text-[11px] ${failed ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {failed && (
                        <Hint text="Emailul cu linkul nu a putut fi trimis; încercați Retrimite">
                          <span className="mr-2 bg-danger-soft px-1.5 py-0.5 uppercase tracking-[0.04em] text-foreground">
                            Netrimis
                          </span>
                        </Hint>
                      )}
                      {invitationLine(a)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canResend && a.invitation && (
                      <NMButton
                        size="sm"
                        variant="ghost"
                        disabled={busy === a.invitation.id}
                        onClick={() => resend(a.invitation!.id)}
                        hint="Pacientul primește din nou pe email linkul spre formulare"
                      >
                        {busy === a.invitation.id ? "Se trimite…" : "Retrimite linkul"}
                      </NMButton>
                    )}
                    {pending.length > 0 && a.appointmentStatus !== "cancelled" && (
                      <>
                        <ShowFormsQrButton appointmentId={a.appointmentId} />
                        <HandOverButton patientId={patientId} appointmentId={a.appointmentId} />
                      </>
                    )}
                  </div>
                </div>
                <ul className="grid gap-px border border-border-muted bg-border-muted">
                  {a.forms.map((f) => {
                    const s = formStatus(f);
                    return (
                      <li key={f.assignmentId} className="flex flex-wrap items-center justify-between gap-2 bg-card px-3 py-2">
                        <span className="text-sm">
                          {f.title}
                          <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
                            {f.isConsent ? "consimțământ" : "formular"}
                            {f.required ? " · obligatoriu" : ""}
                          </span>
                        </span>
                        <span
                          className={`px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] ${
                            s.tone === "done"
                              ? "bg-success-soft text-foreground"
                              : s.tone === "todo"
                                ? "bg-warning-soft text-foreground"
                                : "bg-surface-deep text-muted-foreground"
                          }`}
                        >
                          {s.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
