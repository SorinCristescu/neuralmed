import type { FormField, FormSchema } from "@/features/forms/schema";

// TASK-057: the patient's submitted pre-visit intake, read-only above the
// capture view — the physician reads the answers before starting the
// recording. Fields render in SCHEMA order (the order the patient answered),
// and select values map back to their option labels.

function optionLabel(field: FormField, value: unknown): string {
  const match = field.options?.find((o) => o.value === String(value));
  return match?.label ?? String(value ?? "");
}

function formatValue(field: FormField, value: unknown): string {
  if (value === true) return "Da";
  if (value === false) return "Nu";
  if (Array.isArray(value)) {
    return value.map((v) => optionLabel(field, v)).join(", ");
  }
  if (field.options) return optionLabel(field, value);
  const text = String(value ?? "");
  return field.unit ? `${text} ${field.unit}` : text;
}

export function PreVisitPanel({
  schema,
  values,
}: {
  schema: FormSchema;
  values: Record<string, unknown>;
}) {
  const answered = schema.fields.filter(
    (f) =>
      f.type !== "section" &&
      values[f.key] !== undefined &&
      values[f.key] !== "",
  );
  if (answered.length === 0) return null;

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-8">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Chestionar pre-consultație
        </h2>
        <p className="text-sm text-muted-foreground">
          Completat de pacient înainte de vizită — doar pentru citire.
        </p>
      </div>
      <dl className="grid gap-3">
        {answered.map((f) => (
          <div key={f.key} className="grid gap-0.5">
            <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
              {f.label}
            </dt>
            <dd className="whitespace-pre-wrap text-sm text-foreground">
              {formatValue(f, values[f.key])}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
