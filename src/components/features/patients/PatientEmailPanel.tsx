"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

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
import { NMField, NMInput } from "@/components/nm/input";
import { setPatientEmail } from "@/features/patients/server/email-actions";
import { notify } from "@/lib/toast";

// The email on the Fișa (#75, spec #65): one of the Câmpuri minime. A patient
// without one is either marked «Fără email» (the reason shows here, and they
// get nothing automatically) or still to be asked — «Lipsește emailul».
// Nothing to show once the email is there: the header carries it.

export function PatientEmailPanel({
  patientId,
  email,
  noEmailReason,
}: {
  patientId: string;
  email: string | null;
  noEmailReason: string | null;
}) {
  if (email) return null;
  return noEmailReason ? (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 border border-warning bg-warning-soft p-3" data-doc="fara-email-fisa">
      <p className="text-sm">
        <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Fără email · </span>
        {noEmailReason}. Pacientul nu primește nimic automat pe email.
      </p>
      <EmailDialog key="fara-email" patientId={patientId} reason={noEmailReason} label="Adaugă emailul" />
    </div>
  ) : (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 border border-warning bg-warning-soft p-3" data-doc="lipseste-emailul-fisa">
      <p className="text-sm">Lipsește emailul: pacientul nu primește confirmări și mementouri. Cereți-l pacientului.</p>
      <EmailDialog key="lipseste-emailul" patientId={patientId} reason={null} label="Completează emailul" />
    </div>
  );
}

function EmailDialog({ patientId, reason, label }: { patientId: string; reason: string | null; label: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [noEmail, setNoEmail] = React.useState(false);
  const [noEmailReason, setNoEmailReason] = React.useState(reason ?? "");
  const [pending, setPending] = React.useState(false);

  async function save() {
    setPending(true);
    try {
      const result = await setPatientEmail(
        noEmail ? { patientId, noEmail: true, noEmailReason } : { patientId, email },
      );
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      notify.success(noEmail ? "Pacientul a fost marcat „Fără email”." : "Emailul a fost salvat.");
      setOpen(false);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>
        <NMButton
          type="button"
          variant="ghost"
          size="sm"
          hint="Aici ajung confirmările, mementourile și formularele pacientului"
        >
          {label}
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Emailul pacientului</NMDialogTitle>
          <NMDialogDescription>
            Aici ajung confirmările, mementourile și formularele. Pentru un minor, e emailul aparținătorului.
          </NMDialogDescription>
        </NMDialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) void save();
          }}
        >
          <NMField label="Email" htmlFor="pe-email">
            <NMInput
              id="pe-email"
              type="email"
              value={noEmail ? "" : email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={noEmail}
              autoComplete="off"
              autoFocus
            />
          </NMField>
          {/* Already marked: the mark stays unless an email is recorded. */}
          {!reason && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={noEmail}
                onChange={(e) => setNoEmail(e.target.checked)}
              />
              Fără email — pacientul nu primește nimic automat
            </label>
          )}
          {noEmail && (
            <NMField label="Motivul" htmlFor="pe-reason">
              <NMInput
                id="pe-reason"
                value={noEmailReason}
                onChange={(e) => setNoEmailReason(e.target.value)}
                placeholder="ex.: nu folosește email"
                maxLength={200}
                autoComplete="off"
              />
            </NMField>
          )}
          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={pending}
              hint="Emailul intră în fișă; de acum pacientul primește mesajele cabinetului"
            >
              {pending ? "Se salvează…" : "Salvează"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
