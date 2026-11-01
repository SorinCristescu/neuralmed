import type { FormField, FormSchema } from "@/features/forms/schema";
import { Hint } from "@/components/ui/hint";

// TASK-057: a questionnaire the patient filled before the visit, read-only on
// the visit surface. Open above the capture view, so the physician reads the
// answers before recording; folded above the review and the manual note, so
// it is one click away without pushing the note down (plan Pas 5). Fields
// render in SCHEMA order (the order the patient answered), and select values
// map back to their option labels.

const FILLED_AT = new Intl.DateTimeFormat("ro-RO", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Bucharest",
});

function optionLabel(field: FormField, value: unknown): string {
  const match = field.options?.find((o) => o.value === String(value));
  return match?.label ?? String(value ?? "");
}

function formatValue(
  field: FormField,
  value: unknown,
  codeLabels: Record<string, string>,
): string {
  if (value === true) return "Da";
  if (value === false) return "Nu";
  if (Array.isArray(value)) {
    // Controlled-list answers are codes, or `free:` "other, specify" text.
    return value
      .map((v) =>
        typeof v === "string" && v.startsWith("free:")
          ? `${v.slice(5)} (declarat liber)`
          : typeof v === "string" && codeLabels[v]
            ? codeLabels[v]
            : optionLabel(field, v),
      )
      .join(", ");
  }
  if (field.options) return optionLabel(field, value);
  const text = String(value ?? "");
  return field.unit ? `${text} ${field.unit}` : text;
}

export function PreVisitPanel({
  title,
  submittedAt,
  schema,
  values,
  codeLabels = {},
  folded = false,
}: {
  title: string;
  submittedAt: string;
  schema: FormSchema;
  values: Record<string, unknown>;
  codeLabels?: Record<string, string>;
  /** Folded under review and the manual note; open while recording. */
  folded?: boolean;
}) {
  const answered = schema.fields.filter((f) => {
    const v = values[f.key];
    return (
      f.type !== "section" &&
      v !== undefined &&
      v !== "" &&
      !(Array.isArray(v) && v.length === 0)
    );
  });
  if (answered.length === 0) return null;

  return (
    <details
      open={!folded}
      className="group border border-border-muted bg-card"
    >
      <Hint text="Ce a completat pacientul înainte de vizită; apăsați ca să deschideți sau să închideți" align="start">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-4 p-8 [&::-webkit-details-marker]:hidden">
          <div className="grid gap-1">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              {title}
            </h2>
            <p className="text-sm text-muted-foreground">
              Completat de pacient pe {FILLED_AT.format(new Date(submittedAt))}{" "}
              · doar pentru citire.
            </p>
          </div>
          <span
            aria-hidden
            className="font-mono text-base text-muted-foreground transition-transform duration-150 group-open:rotate-45"
          >
            +
          </span>
        </summary>
      </Hint>
      <dl className="grid gap-3 px-8 pb-8">
        {answered.map((f) => (
          <div key={f.key} className="grid gap-0.5">
            <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
              {f.label}
            </dt>
            <dd className="whitespace-pre-wrap text-sm text-foreground">
              {formatValue(f, values[f.key], codeLabels)}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
