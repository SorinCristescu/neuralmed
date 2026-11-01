"use client";

import * as React from "react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { Icd10Picker } from "@/components/features/scribe/Icd10Picker";
import { ManualMedicationLines } from "@/components/features/scribe/ManualMedicationLines";
import { NMField } from "@/components/nm/input";
import type { FormField, FormSchema } from "@/features/forms/schema";
import { isCodedField } from "@/features/scribe/coded-fields";
import type { Icd10Selection, MedicationLine } from "@/lib/ai/extraction/extract";
import { notify } from "@/lib/toast";

// The fill-in step of a form-based document (0080): the practice's document
// form on the shared FormRenderer, with the ICD-10 and medicine nomenclature
// pickers for coded fields — the same split the manual note uses. Coded values
// live outside the form state; the form only owns the plain fields.

export function DocumentForm({
  schema,
  initialValues,
  pending,
  submitLabel,
  onSubmit,
}: {
  schema: FormSchema;
  initialValues: Record<string, unknown>;
  pending: boolean;
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => void;
}) {
  const codedFields = React.useMemo(() => schema.fields.filter(isCodedField), [schema]);
  const [coded, setCoded] = React.useState<Record<string, unknown[]>>(() =>
    Object.fromEntries(
      codedFields.map((f) => [
        f.key,
        Array.isArray(initialValues[f.key]) ? (initialValues[f.key] as unknown[]) : [],
      ]),
    ),
  );

  // Required-ness of coded fields is checked here, not by the form resolver,
  // because their values are not in the form state.
  const formSchema = React.useMemo<FormSchema>(
    () => ({
      ...schema,
      fields: schema.fields.map((f) => (isCodedField(f) ? { ...f, required: false } : f)),
    }),
    [schema],
  );
  const plainInitial = React.useMemo(
    () =>
      Object.fromEntries(
        Object.entries(initialValues).filter(([k]) => !codedFields.some((f) => f.key === k)),
      ),
    [initialValues, codedFields],
  );

  const renderCoded = (field: FormField) => {
    const original = schema.fields.find((f) => f.key === field.key) ?? field;
    const label = original.required ? `${original.label} *` : original.label;
    const id = `doc-${field.key}`;
    return (
      <NMField label={label} htmlFor={id}>
        {field.safetyType === "icd10" ? (
          <Icd10Picker
            id={id}
            value={(coded[field.key] as Icd10Selection[] | undefined) ?? []}
            onChange={(next) => setCoded((prev) => ({ ...prev, [field.key]: next }))}
            readOnly={pending}
          />
        ) : (
          <ManualMedicationLines
            value={(coded[field.key] as MedicationLine[] | undefined) ?? []}
            onChange={(next) => setCoded((prev) => ({ ...prev, [field.key]: next }))}
            disabled={pending}
          />
        )}
      </NMField>
    );
  };

  return (
    <FormRenderer
      surface="cabinet"
      schema={formSchema}
      initialValues={plainInitial}
      renderField={(field) => (isCodedField(field) ? renderCoded(field) : undefined)}
      onSubmit={(formValues) => {
        const missing = codedFields.find((f) => f.required && (coded[f.key]?.length ?? 0) === 0);
        if (missing) {
          notify.error(`Câmpul „${missing.label}” este obligatoriu.`);
          return;
        }
        const plain = Object.fromEntries(
          Object.entries(formValues).filter(([k]) => !codedFields.some((f) => f.key === k)),
        );
        onSubmit({ ...plain, ...coded });
      }}
      submitLabel={submitLabel}
      submitHint="Documentul devine PDF semnat în fișă; după emitere nu se mai modifică"
      disabled={pending}
      idPrefix="doc"
    />
  );
}
