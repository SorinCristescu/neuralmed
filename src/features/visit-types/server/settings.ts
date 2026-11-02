import "server-only";

import { and, asc, count, eq, gt, ne, sql } from "drizzle-orm";

import { validateAssignableTemplate } from "@/features/forms/server/archive";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import type { SpecialtyValue } from "@/features/onboarding/specialties";
import { canManage } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates, practices, visitTypes } from "@/lib/db/tier1/schema";

// Organizație › Prețuri (7.7): the cabinet's visit types after onboarding —
// name, duration, price, online booking, active — and whether the Recepția AI
// may say the prices. Plain module (not "use server") so isolation tests can
// call it with a hand-built context; actions.ts wraps it, and onboarding's
// operational step goes through the same save and delete.
//
// A visit type an appointment points at is never deleted (the foreign key
// has no cascade, and the history must keep its name): it is deactivated.

export type VisitTypeFailure = {
  ok: false;
  error: { code: "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE"; message: string };
};

const fail = (code: VisitTypeFailure["error"]["code"], message: string): VisitTypeFailure => ({
  ok: false,
  error: { code, message },
});

const FORBIDDEN = fail("FORBIDDEN", "Doar administratorul configurează tipurile de vizită și prețurile.");
const GONE = fail("GONE", "Tipul de vizită nu există.");

export type VisitTypeRow = {
  id: string;
  name: string;
  specialty: string;
  durationMin: number;
  priceCents: number;
  onlineBooking: boolean;
  active: boolean;
  /** «office» or «video» (0143, #251). */
  modality: string;
  noteTemplateId: string | null;
  intakeTemplateId: string | null;
  /** Appointments that point at it: when > 0 it can be deactivated, not deleted. */
  appointmentCount: number;
};

export type PricesView = {
  visitTypes: VisitTypeRow[];
  templates: { id: string; kind: string; name: string }[];
  disclosePrices: boolean;
  /** Telemedicina is available: the editor offers «Video» (#251). */
  telemedicine: boolean;
};

export async function getPricesViewForContext(ctx: PracticeContext): Promise<PricesView | null> {
  if (!canManage(ctx)) return null;
  const used = db1
    .select({ visitTypeId: appointments.visitTypeId, n: count().as("n") })
    .from(appointments)
    .where(eq(appointments.practiceId, ctx.practiceId))
    .groupBy(appointments.visitTypeId)
    .as("used");
  const [types, templates, practice] = await Promise.all([
    db1
      .select({
        id: visitTypes.id,
        name: visitTypes.name,
        specialty: visitTypes.specialty,
        durationMin: visitTypes.durationMin,
        priceCents: visitTypes.priceCents,
        onlineBooking: visitTypes.onlineBooking,
        active: visitTypes.active,
        modality: visitTypes.modality,
        noteTemplateId: visitTypes.noteTemplateId,
        intakeTemplateId: visitTypes.intakeTemplateId,
        appointmentCount: sql<number>`coalesce(${used.n}, 0)::int`,
      })
      .from(visitTypes)
      .leftJoin(used, eq(used.visitTypeId, visitTypes.id))
      .where(eq(visitTypes.practiceId, ctx.practiceId))
      .orderBy(sql`${visitTypes.active} desc`, asc(visitTypes.name)),
    db1
      .select({ id: formTemplates.id, kind: formTemplates.kind, name: formTemplates.name })
      .from(formTemplates)
      .where(
        and(
          eq(formTemplates.practiceId, ctx.practiceId),
          gt(formTemplates.currentVersion, 0),
          ne(formTemplates.status, "archived"),
        ),
      )
      .orderBy(asc(formTemplates.name)),
    db1.query.practices.findFirst({
      where: eq(practices.id, ctx.practiceId),
      columns: { settings: true },
    }),
  ]);
  const settings = (practice?.settings ?? {}) as { voicePriceDisclosure?: unknown };
  return {
    visitTypes: types,
    templates,
    disclosePrices: settings.voicePriceDisclosure === true,
    telemedicine: telemedicineEnabled(),
  };
}

export type VisitTypeInput = {
  id?: string;
  name: string;
  specialty: SpecialtyValue;
  durationMin: number;
  priceCents: number;
  /** null clears the slot; undefined leaves it as it is. */
  noteTemplateId?: string | null;
  intakeTemplateId?: string | null;
  onlineBooking?: boolean;
  active?: boolean;
  /** «video» makes it a Teleconsultație (#251); undefined leaves it as it is. */
  modality?: "office" | "video";
};

const VIDEO_NEEDS_PRICE = "O teleconsultație are un preț mai mare decât 0.";

export async function saveVisitTypeForContext(
  ctx: PracticeContext,
  input: VisitTypeInput,
): Promise<{ ok: true; id: string } | VisitTypeFailure> {
  if (!canManage(ctx)) return FORBIDDEN;

  // A video visit type is never free (Q-P4). When the save leaves the
  // modality as it is, the stored one decides.
  let modality = input.modality;
  if (modality === undefined && input.id && input.priceCents <= 0) {
    const [existing] = await db1
      .select({ modality: visitTypes.modality })
      .from(visitTypes)
      .where(and(eq(visitTypes.id, input.id), eq(visitTypes.practiceId, ctx.practiceId)));
    modality = existing?.modality === "video" ? "video" : undefined;
  }
  if (modality === "video" && input.priceCents <= 0) return fail("VALIDATION", VIDEO_NEEDS_PRICE);
  if (input.modality === "video" && !telemedicineEnabled()) {
    return fail("VALIDATION", "Telemedicina nu este disponibilă încă.");
  }

  // Assigned templates must be the cabinet's own, of the right kind, and not
  // archived (TASK-077). Clearing a slot is always allowed — it is how a
  // form gets free to be archived (7.6).
  const checks = [
    input.noteTemplateId ? { templateId: input.noteTemplateId, kind: "clinical_note" as const } : null,
    input.intakeTemplateId ? { templateId: input.intakeTemplateId, kind: "previsit_intake" as const } : null,
  ].filter((c) => c !== null);
  for (const check of checks) {
    const assignable = await validateAssignableTemplate(ctx.practiceId, check);
    if (!assignable.ok) return fail("VALIDATION", assignable.message);
  }

  const values = {
    name: input.name,
    specialty: input.specialty,
    durationMin: input.durationMin,
    priceCents: input.priceCents,
    ...(input.noteTemplateId !== undefined ? { noteTemplateId: input.noteTemplateId } : {}),
    ...(input.intakeTemplateId !== undefined ? { intakeTemplateId: input.intakeTemplateId } : {}),
    ...(input.onlineBooking !== undefined ? { onlineBooking: input.onlineBooking } : {}),
    ...(input.active !== undefined ? { active: input.active } : {}),
    ...(input.modality !== undefined ? { modality: input.modality } : {}),
  };

  if (input.id) {
    const [updated] = await db1
      .update(visitTypes)
      .set(values)
      .where(and(eq(visitTypes.id, input.id), eq(visitTypes.practiceId, ctx.practiceId)))
      .returning({ id: visitTypes.id });
    return updated ? { ok: true, id: updated.id } : GONE;
  }
  const [created] = await db1
    .insert(visitTypes)
    .values({ practiceId: ctx.practiceId, ...values })
    .returning({ id: visitTypes.id });
  return { ok: true, id: created.id };
}

export async function setVisitTypeActiveForContext(
  ctx: PracticeContext,
  input: { id: string; active: boolean },
): Promise<{ ok: true } | VisitTypeFailure> {
  if (!canManage(ctx)) return FORBIDDEN;
  const [row] = await db1
    .update(visitTypes)
    .set({ active: input.active })
    .where(and(eq(visitTypes.id, input.id), eq(visitTypes.practiceId, ctx.practiceId)))
    .returning({ id: visitTypes.id });
  return row ? { ok: true } : GONE;
}

/** Deletes a visit type no appointment points at; a used one is refused. */
export async function deleteVisitTypeForContext(
  ctx: PracticeContext,
  input: { id: string },
): Promise<{ ok: true } | VisitTypeFailure> {
  if (!canManage(ctx)) return FORBIDDEN;
  return db1.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: visitTypes.id })
      .from(visitTypes)
      .where(and(eq(visitTypes.id, input.id), eq(visitTypes.practiceId, ctx.practiceId)))
      .for("update");
    if (!row) return GONE;
    const [{ n }] = await tx
      .select({ n: count() })
      .from(appointments)
      .where(eq(appointments.visitTypeId, row.id));
    if (n > 0) {
      return fail(
        "CONFLICT",
        `Tipul de vizită are ${n === 1 ? "o programare" : `${n} programări`} și nu se poate șterge. Dezactivați-l: nu mai poate fi ales la programări noi, iar istoricul rămâne.`,
      );
    }
    await tx.delete(visitTypes).where(eq(visitTypes.id, row.id));
    return { ok: true as const };
  });
}

/** «Recepția AI poate comunica prețurile». The doctor's assistant always sees them. */
export async function setPriceDisclosureForContext(
  ctx: PracticeContext,
  input: { on: boolean },
): Promise<{ ok: true } | VisitTypeFailure> {
  if (!canManage(ctx)) return FORBIDDEN;
  const [row] = await db1
    .update(practices)
    .set({
      settings: sql`coalesce(${practices.settings}, '{}'::jsonb) - 'priceList' || jsonb_build_object('voicePriceDisclosure', ${input.on}::boolean)`,
    })
    .where(eq(practices.id, ctx.practiceId))
    .returning({ id: practices.id });
  return row ? { ok: true } : fail("GONE", "Cabinetul nu există.");
}
