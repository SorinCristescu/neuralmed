"use client";

import * as React from "react";

import { reviewIcd10 } from "@/features/scribe/server/actions";
import type { Icd10Selection } from "@/lib/ai/extraction/extract";
import type { ReviewFieldEntry } from "@/features/scribe/server/review";
import { Icd10Picker } from "@/components/features/scribe/Icd10Picker";
import { NMButton } from "@/components/nm/button";
import { notify } from "@/lib/toast";

// ICD-10 selection on the AI review (TASK-041, FR-013): the shared
// nomenclature picker plus a save that persists the selection to the draft.
// The AI's proposed search terms are starting points, never values.

export function Icd10Combobox({
  visitId,
  fieldKey,
  entry,
  readOnly,
  onEntryChange,
}: {
  visitId: string;
  fieldKey: string;
  entry: ReviewFieldEntry;
  readOnly: boolean;
  onEntryChange: (entry: ReviewFieldEntry) => void;
}) {
  const aiTerms: string[] =
    Array.isArray(entry.value) && typeof entry.value[0] === "string"
      ? (entry.value as string[])
      : [];
  const committed: Icd10Selection[] =
    Array.isArray(entry.value) &&
    entry.value.length > 0 &&
    typeof entry.value[0] === "object" &&
    entry.value[0] !== null &&
    "code" in (entry.value[0] as object)
      ? (entry.value as Icd10Selection[])
      : [];

  const [selection, setSelection] = React.useState<Icd10Selection[]>(committed);
  const [saving, setSaving] = React.useState(false);

  const save = async () => {
    if (selection.length === 0) {
      notify.error("Alegeți cel puțin un diagnostic din nomenclator.");
      return;
    }
    setSaving(true);
    try {
      const result = await reviewIcd10({
        visitId,
        fieldKey,
        codes: selection.map((s) => s.code),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      onEntryChange(result.data.entry);
      notify.success("Diagnosticul a fost salvat.");
    } catch {
      notify.error("Selecția nu a fost salvată — reîncercați.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-2">
      <Icd10Picker
        value={selection}
        onChange={setSelection}
        readOnly={readOnly}
        suggestions={committed.length === 0 ? aiTerms : []}
      />
      {!readOnly && (
        <NMButton
          size="sm"
          className="justify-self-start"
          disabled={saving || selection.length === 0}
          onClick={() => void save()}
          hint="Diagnosticele intră în nota consultației"
          disabledHint={saving ? "Se salvează…" : "Alegeți întâi cel puțin un diagnostic"}
        >
          {saving ? "Se salvează…" : "Salvează diagnosticul"}
        </NMButton>
      )}
    </div>
  );
}
