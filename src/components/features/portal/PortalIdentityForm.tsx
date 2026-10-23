"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import { CONTACT_MESSAGE } from "@/components/features/portal/portalLinkCopy";
import { confirmMyIdentity } from "@/features/portal/server/link-actions";

// «Cine sunteți?» (spec #1, D13): several patients of a cabinet share this
// phone or email, so the portal asks which one is signing in before it
// opens any record.

export function PortalIdentityForm({
  afterFailure = false,
}: {
  afterFailure?: boolean;
}) {
  const router = useRouter();
  const [fullName, setFullName] = React.useState("");
  const [dateOfBirth, setDateOfBirth] = React.useState("");
  const [pending, setPending] = React.useState(false);
  // After a failed try the cabinet is already told; the form stays while tries remain.
  const [message, setMessage] = React.useState<string | null>(
    afterFailure ? CONTACT_MESSAGE : null,
  );
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    setError(null);
    if (fullName.trim().length < 3 || !dateOfBirth) {
      setError("Completați numele complet și data nașterii.");
      return;
    }
    setPending(true);
    try {
      const result = await confirmMyIdentity({ fullName, dateOfBirth });
      if (result.kind === "linked" || result.kind === "none") router.refresh();
      else if (result.kind === "invalid")
        setError("Completați numele complet și data nașterii.");
      else {
        setMessage(CONTACT_MESSAGE);
        setDone(result.triesLeft === 0);
      }
    } finally {
      setPending(false);
    }
  }

  const status = message ? (
    <p role="status" className="text-sm text-muted-foreground">
      {message}
    </p>
  ) : null;
  if (done) return status;

  return (
    <>
      {status && (
        <>
          {status}
          <p className="text-xs text-faint">
            Ați greșit ceva? Verificați numele complet și data nașterii și
            încercați din nou.
          </p>
        </>
      )}
      <form
        className="grid gap-4 text-left"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pending) void submit();
        }}
      >
        <NMField label="Numele complet" htmlFor="portal-name" error={error}>
          <NMInput
            id="portal-name"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </NMField>
        <NMField label="Data nașterii" htmlFor="portal-dob">
          <NMInput
            id="portal-dob"
            type="date"
            autoComplete="bday"
            value={dateOfBirth}
            onChange={(e) => setDateOfBirth(e.target.value)}
          />
        </NMField>
        <NMButton type="submit" disabled={pending}>
          {pending ? "Se verifică…" : "Deschide fișa mea"}
        </NMButton>
      </form>
    </>
  );
}
