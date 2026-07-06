"use client";

import { BuilderShell } from "@/components/features/form-builder/BuilderShell";
import type { FormField, FormSchema } from "@/features/forms/schema";

// Dev-only layout harness for the builder (mirrors the (practice) shell's
// viewport-locked height chain): long field list + palette drawer so the
// three independent scroll regions are testable without auth. Autosave
// fires against the real server action and fails unauthenticated — layout
// only, ignore the toast.
const fields: FormField[] = Array.from({ length: 28 }, (_, i) =>
  i % 7 === 0
    ? {
        key: `sectiune_${i}`,
        label: `Secțiunea ${i / 7 + 1}`,
        type: "section" as const,
        required: false,
      }
    : {
        key: `camp_${i}`,
        label: `Câmp de test numărul ${i} cu o etichetă ceva mai lungă decât media`,
        type: "text" as const,
        required: i % 3 === 0,
      },
);

const schema: FormSchema = {
  title: "Formular de test layout",
  locale: "ro",
  fields,
};

export default function DevBuilderPage() {
  return (
    <div className="flex h-svh flex-col overflow-hidden">
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col p-8 pb-4">
          <BuilderShell
            templateId="00000000-0000-0000-0000-000000000000"
            templateName="Formular de test layout"
            currentVersion={0}
            frozenKeys={[]}
            initialSchema={schema}
          />
        </div>
      </main>
    </div>
  );
}
