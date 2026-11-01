"use client";

import * as React from "react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import type { FormSchema } from "@/features/forms/schema";
import { notify } from "@/lib/toast";

// Live preview (TASK-019): the exact shared FormRenderer the patient intake
// and manual note editor use, fed the in-progress draft — what you see is
// what the schema renders, nothing simulated.
export function PreviewPane({ schema }: { schema: FormSchema }) {
  if (schema.fields.length === 0) {
    return (
      <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Adăugați câmpuri pentru a vedea previzualizarea.
      </p>
    );
  }

  return (
    <FormRenderer
      // Remount when the structure changes so RHF defaults stay in sync.
      key={schema.fields.map((f) => `${f.key}:${f.type}`).join("|")}
      schema={schema}
      // The builder is a physician surface. Note this means the preview shows
      // the CABINET rendering — a form destined for patients may look
      // different to them; that difference is the safety policy doing its job.
      surface="cabinet"
      idPrefix="preview"
      submitLabel="Trimite (test)"
      submitHint="Doar o probă: nimic nu se salvează"
      onSubmit={() => {
        notify.success("Previzualizare — datele nu se salvează nicăieri.");
      }}
    />
  );
}
