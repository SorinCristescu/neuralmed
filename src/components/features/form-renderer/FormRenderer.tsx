"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { FieldInput } from "@/components/features/form-renderer/FieldInput";
import type { FormSchema } from "@/features/forms/schema";
import {
  buildDefaultValues,
  buildFormValuesSchema,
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
  disabled?: boolean;
  idPrefix?: string;
};

export function FormRenderer({
  schema,
  onSubmit,
  submitLabel = "Trimite",
  disabled,
  idPrefix,
}: Props) {
  const resolver = React.useMemo(
    () => zodResolver(buildFormValuesSchema(schema)),
    [schema],
  );
  const defaultValues = React.useMemo(
    () => buildDefaultValues(schema),
    [schema],
  );

  const form = useForm<Record<string, unknown>>({
    resolver,
    defaultValues,
    mode: "onBlur",
  });

  return (
    <form
      onSubmit={form.handleSubmit((values) => onSubmit(values))}
      noValidate
      className="grid max-w-xl gap-5"
    >
      <h2 className="font-sans text-2xl font-bold tracking-tight">
        {schema.title}
      </h2>
      {schema.fields.map((field) => (
        <FieldInput
          key={field.key}
          field={field}
          control={form.control}
          idPrefix={idPrefix}
          disabled={disabled || form.formState.isSubmitting}
        />
      ))}
      <div>
        <NMButton
          type="submit"
          disabled={disabled || form.formState.isSubmitting}
        >
          {form.formState.isSubmitting ? "Se trimite…" : submitLabel}
        </NMButton>
      </div>
    </form>
  );
}
