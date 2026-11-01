"use client";

import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { FieldInput } from "@/components/features/form-renderer/FieldInput";
import type { FormField, FormSchema } from "@/features/forms/schema";
import type { FormSurface } from "@/features/forms/safety-types";
import {
  buildDefaultValues,
  buildFormValuesSchema,
  isFieldVisible,
} from "@/features/forms/values";
import { NMButton } from "@/components/nm/button";

// Renders ANY FormSchema as a working form (TASK-017): builder preview,
// patient-facing intake, and the manual note editor all share this one
// component — the form-schema-as-contract mechanism made visible. The zod
// values validator is generated from the schema, so validation always
// matches the definition.

type Props = {
  schema: FormSchema;
  onSubmit: (values: Record<string, unknown>) => void | Promise<void>;
  submitLabel?: string;
  /** The submit button's contextual hint: what sending does here. */
  submitHint?: string;
  disabled?: boolean;
  idPrefix?: string;
  // Seed the form with previously-entered values (e.g. an offline manual-note
  // draft restored from IndexedDB). Merged over the schema's blank defaults;
  // only read at mount, so pass the values already resolved.
  initialValues?: Record<string, unknown>;
  /**
   * Which trust boundary this form is rendered on. Safety-typed fields resolve
   * their behaviour from it (src/features/forms/safety-types.ts): a patient may
   * declare a medication but must never code a diagnosis.
   *
   * Defaults to "patient" — the stricter policy — so a consumer that forgets to
   * declare its surface fails closed rather than granting physician behaviour
   * to an unauthenticated page.
   */
  surface?: FormSurface;
  /** Scopes practice-local terminology extensions (§5.4). */
  practiceId?: string;
  /**
   * Render a field yourself instead of the standard input — returning
   * undefined falls back to it. The field keeps its place in the form, but
   * its value is then owned by the caller, outside the form state (the manual
   * note uses this for the ICD-10 and medication nomenclature pickers).
   */
  renderField?: (field: FormField) => React.ReactNode | undefined;
};

export function FormRenderer({
  schema,
  onSubmit,
  submitLabel = "Trimite",
  submitHint,
  disabled,
  idPrefix,
  initialValues,
  surface = "patient",
  practiceId,
  renderField,
}: Props) {
  const resolver = React.useMemo(
    () => zodResolver(buildFormValuesSchema(schema)),
    [schema],
  );
  const defaultValues = React.useMemo(
    () => ({ ...buildDefaultValues(schema), ...(initialValues ?? {}) }),
    [schema, initialValues],
  );

  // Patient surfaces (link, legacy intake, kiosk) keep the button off until
  // every required field is filled: every field there lives in the form
  // state. Cabinet surfaces may own fields outside it (renderField: ICD-10,
  // medication pickers), so there the check stays on submit.
  const gate = surface === "patient";
  const form = useForm<Record<string, unknown>>({
    resolver,
    defaultValues,
    mode: gate ? "onChange" : "onBlur",
  });
  const blocked = gate && !form.formState.isValid;
  // Conditional fields (showWhen) follow the answers as they change.
  const hasConditions = schema.fields.some((f) => f.showWhen);
  const watched = useWatch({ control: form.control }) as Record<string, unknown>;
  const visible = (field: FormField) => !hasConditions || isFieldVisible(schema, field, watched);
  const hintId = `${idPrefix ?? "form"}-submit-hint`;

  return (
    <form
      onSubmit={form.handleSubmit((values) => onSubmit(values))}
      noValidate
      className="grid max-w-xl gap-5"
    >
      <h2 className="font-sans text-2xl font-bold tracking-tight">
        {schema.title}
      </h2>
      {schema.fields.filter(visible).map((field) => {
        const custom = renderField?.(field);
        if (custom !== undefined) {
          return <React.Fragment key={field.key}>{custom}</React.Fragment>;
        }
        return (
          <FieldInput
            key={field.key}
            field={field}
            control={form.control}
            idPrefix={idPrefix}
            disabled={disabled || form.formState.isSubmitting}
            surface={surface}
            practiceId={practiceId}
          />
        );
      })}
      <div className="grid gap-2">
        <NMButton
          type="submit"
          className="w-fit"
          disabled={disabled || form.formState.isSubmitting || blocked}
          aria-describedby={blocked ? hintId : undefined}
          hint={submitHint}
          disabledHint={
            form.formState.isSubmitting
              ? "Se trimite…"
              : blocked
                ? "Completați câmpurile marcate cu * ca să continuați"
                : "Formularul nu se poate trimite acum"
          }
        >
          {form.formState.isSubmitting ? "Se trimite…" : submitLabel}
        </NMButton>
        {blocked && (
          <p id={hintId} className="font-mono text-xs text-muted-foreground">
            Completați câmpurile marcate cu * ca să continuați.
          </p>
        )}
      </div>
    </form>
  );
}
