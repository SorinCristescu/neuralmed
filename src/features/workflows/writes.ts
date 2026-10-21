import { z } from "zod";

import { PIPELINE_STATUSES } from "@/features/platform/campaigns-shared";

// What a workflow may write (docs/plans/automatizari.md, step 17). A closed
// list: each target names the fields a step may set and validates them.
// There are no deletes. Pure: the nodes' settings and the server writers
// (server/writes.ts) share it.

export const DEMO_STATUSES = ["new", "confirmed", "done", "cancelled"] as const;
export const ACTIVITY_KINDS = ["nota", "apel", "email", "intalnire", "demo", "status"] as const;

export type WriteField = { key: string; label: string; options?: readonly string[] };

export const WRITE_TARGETS = {
  lista_cold: {
    kind: "update",
    label: "Listă cold",
    fields: [
      { key: "status", label: "Stare", options: PIPELINE_STATUSES },
      { key: "notes", label: "Note" },
    ],
    schema: z
      .object({ status: z.enum(PIPELINE_STATUSES).optional(), notes: z.string().max(5000).optional() })
      .strict()
      .refine((v) => v.status !== undefined || v.notes !== undefined, "Setați cel puțin „status” sau „notes”."),
  },
  cereri_demo: {
    kind: "update",
    label: "Cereri demo",
    fields: [{ key: "status", label: "Stare", options: DEMO_STATUSES }],
    schema: z.object({ status: z.enum(DEMO_STATUSES) }).strict(),
  },
  activitate_campanii: {
    kind: "insert",
    label: "Activitate campanii",
    fields: [
      { key: "targetId", label: "Cabinetul (id din Listă cold)" },
      { key: "kind", label: "Tip", options: ACTIVITY_KINDS },
      { key: "summary", label: "Rezumat" },
    ],
    schema: z
      .object({
        targetId: z.string().uuid("targetId trebuie să fie id-ul unui cabinet din Listă cold."),
        kind: z.enum(ACTIVITY_KINDS),
        summary: z.string().trim().min(1).max(500),
      })
      .strict(),
  },
} as const;

export type WriteTarget = keyof typeof WRITE_TARGETS;

export const UPDATE_TARGETS = (Object.keys(WRITE_TARGETS) as WriteTarget[]).filter((k) => WRITE_TARGETS[k].kind === "update");
export const INSERT_TARGETS = (Object.keys(WRITE_TARGETS) as WriteTarget[]).filter((k) => WRITE_TARGETS[k].kind === "insert");

/** "status: identificat, …; notes" — the help line under a step's fields. */
export function describeFields(target: WriteTarget): string {
  return (WRITE_TARGETS[target].fields as readonly WriteField[])
    .map((f) => (f.options ? `${f.key} (${f.options.join(", ")})` : f.key))
    .join("; ");
}

/** The values to write, from the step's name → value pairs, validated. */
export function parseWrite(
  target: WriteTarget,
  pairs: { name: string; value: unknown }[],
): { ok: true; values: Record<string, unknown> } | { ok: false; message: string } {
  const values = Object.fromEntries(pairs.map((p) => [p.name.trim(), p.value === null ? undefined : p.value]));
  const parsed = WRITE_TARGETS[target].schema.safeParse(values);
  if (parsed.success) return { ok: true, values: parsed.data as Record<string, unknown> };
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".");
  if (issue?.code === "unrecognized_keys") {
    return { ok: false, message: `câmpuri nepermise: ${issue.keys.join(", ")}. Permise: ${describeFields(target)}.` };
  }
  return { ok: false, message: `${field ? `${field}: ` : ""}${issue?.message ?? "date invalide"}.` };
}
