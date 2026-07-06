"use client";

import * as React from "react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import type { FormSchema } from "@/features/forms/schema";

// Kitchen-sink FormSchema exercising every field type + safety types —
// the TASK-017 verification page (dev-only, like /dev/ui).
const KITCHEN_SINK: FormSchema = {
  title: "Notă consultație cardiologie (demo)",
  locale: "ro",
  fields: [
    { key: "sectiune_anamneza", label: "Anamneză", type: "section", required: false },
    {
      key: "motivul_prezentarii",
      label: "Motivul prezentării",
      type: "textarea",
      required: true,
      aiInstructions: "Rezumatul simptomelor relatate de pacient.",
    },
    { key: "debut", label: "Debutul simptomelor", type: "text", required: false },
    {
      key: "durere_toracica",
      label: "Intensitatea durerii toracice",
      type: "scale",
      required: true,
      options: Array.from({ length: 10 }, (_, i) => ({
        value: String(i + 1),
        label: String(i + 1),
      })),
    },
    { key: "sectiune_examen", label: "Examen clinic", type: "section", required: false },
    {
      key: "tensiune_sistolica",
      label: "Tensiune arterială sistolică",
      type: "number",
      required: true,
      unit: "mmHg",
    },
    {
      key: "frecventa_cardiaca",
      label: "Frecvență cardiacă",
      type: "number",
      required: false,
      unit: "bpm",
    },
    {
      key: "ritm",
      label: "Ritm",
      type: "select",
      required: true,
      options: [
        { value: "sinusal", label: "Sinusal" },
        { value: "fibrilatie", label: "Fibrilație atrială" },
        { value: "flutter", label: "Flutter atrial" },
      ],
    },
    {
      key: "semne_asociate",
      label: "Semne asociate",
      type: "multiselect",
      required: false,
      options: [
        { value: "dispnee", label: "Dispnee" },
        { value: "palpitatii", label: "Palpitații" },
        { value: "edeme", label: "Edeme gambiere" },
        { value: "sincopa", label: "Sincopă" },
      ],
    },
    { key: "sectiune_concluzii", label: "Concluzii", type: "section", required: false },
    {
      key: "diagnostic",
      label: "Diagnostic (ICD-10)",
      type: "text",
      required: true,
      safetyType: "icd10",
      aiInstructions: "Doar termeni de căutare, niciodată coduri direct.",
    },
    {
      key: "tratament",
      label: "Tratament recomandat",
      type: "textarea",
      required: false,
      safetyType: "medication",
    },
    {
      key: "semnal_alarma",
      label: "Prezintă semne de alarmă",
      type: "checkbox",
      required: false,
      safetyType: "red_flag",
    },
    { key: "data_control", label: "Data controlului", type: "date", required: false },
    {
      key: "consimtamant",
      label: "Pacientul a fost informat și este de acord",
      type: "checkbox",
      required: true,
    },
  ],
};

export default function DevFormsPage() {
  const [submitted, setSubmitted] = React.useState<Record<string, unknown> | null>(null);

  return (
    <main className="mx-auto grid max-w-3xl gap-8 p-8">
      <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
        /dev/forms — FormRenderer kitchen sink (TASK-017)
      </p>

      <FormRenderer
        schema={KITCHEN_SINK}
        submitLabel="Salvează nota"
        onSubmit={(values) => setSubmitted(values)}
      />

      {submitted && (
        <section className="grid gap-2 border-t border-border-muted pt-6">
          <h2 className="font-sans text-lg font-semibold tracking-tight">
            Valori trimise
          </h2>
          <pre className="overflow-x-auto border border-border-muted bg-surface-card p-4 font-mono text-xs">
            {JSON.stringify(submitted, null, 2)}
          </pre>
        </section>
      )}
    </main>
  );
}
