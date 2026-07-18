"use client";

import * as React from "react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import type { FormSchema } from "@/features/forms/schema";
import { submitIntake, type IntakeSubmit } from "@/features/intake/server/actions";

const ERROR_COPY: Record<Exclude<IntakeSubmit, { ok: true }>["reason"], string> = {
  validation: "Vă rugăm să verificați câmpurile marcate și să reîncercați.",
  used: "Acest chestionar a fost deja trimis.",
  expired: "Linkul a expirat. Contactați cabinetul.",
  rate_limited: "Prea multe încercări. Contactați cabinetul.",
  invalid: "Link invalid. Contactați cabinetul.",
};

export function IntakeForm({ token, schema }: { token: string; schema: FormSchema }) {
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (done) {
    return (
      <div className="grid gap-2">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Mulțumim
        </h1>
        <p className="text-sm text-muted-foreground">
          Răspunsurile au fost trimise. Medicul le va vedea înainte de consultație.
        </p>
      </div>
    );
  }

  const onSubmit = async (values: Record<string, unknown>) => {
    setError(null);
    const r = await submitIntake(token, values);
    if (r.ok) {
      setDone(true);
      return;
    }
    setError(ERROR_COPY[r.reason]);
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Chestionar pre-consultație
        </h1>
        <p className="text-sm text-muted-foreground">
          Completați înainte de vizită. Răspunsurile ajung direct la medic.
        </p>
      </div>
      {error && (
        <p className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <FormRenderer schema={schema} onSubmit={onSubmit} submitLabel="Trimite răspunsurile" />
    </div>
  );
}
