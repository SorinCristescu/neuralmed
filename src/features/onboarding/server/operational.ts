"use server";

import { and, eq, gt, ne } from "drizzle-orm";
import { z } from "zod";

import { validateAssignableTemplate } from "@/features/forms/server/archive";
import { SPECIALTY_VALUES } from "@/features/onboarding/specialties";
import { canManage, isPhysician, type ClinicalRole } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { emitPlatformEvent } from "@/lib/platform/events";
import { billingStepRequired } from "@/features/billing/server/stripe";

// Operational-step server actions (TASK-027, FR-001): per-physician weekly
// hours (the slot engine's input, FR-018), physician specialties, visit
// types (with note/intake template assignment) and CNAS details. Same
// conventions as the other onboarding actions: Zod → authz (owner/admin) →
// execute; practice scoping on every query.

export type OperationalFailure = {
  ok: false;
  error: { code: "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE"; message: string };
};

function fail(
  code: OperationalFailure["error"]["code"],
  message: string,
): OperationalFailure {
  return { ok: false, error: { code, message } };
}

async function requireAdmin() {
  const ctx = await getPracticeContext();
  return canManage(ctx) ? ctx : null;
}

// Snapshot for the step UI.
export async function getOperational() {
  const ctx = await getPracticeContext();

  const [practice, team, availability, types, templates] = await Promise.all([
    db1.query.practices.findFirst({ where: eq(practices.id, ctx.practiceId) }),
    db1.query.members.findMany({
      where: and(eq(members.practiceId, ctx.practiceId), eq(members.role, "physician")),
      orderBy: members.createdAt,
    }),
    db1.query.memberAvailability.findMany({
      where: eq(memberAvailability.practiceId, ctx.practiceId),
    }),
    db1.query.visitTypes.findMany({
      where: eq(visitTypes.practiceId, ctx.practiceId),
      orderBy: visitTypes.createdAt,
    }),
    db1.query.formTemplates.findMany({
      where: and(
        eq(formTemplates.practiceId, ctx.practiceId),
        gt(formTemplates.currentVersion, 0),
        // Archived templates are not assignable (TASK-077).
        ne(formTemplates.status, "archived"),
      ),
    }),
  ]);
  if (!practice) return fail("GONE", "Cabinetul nu există.");

  const cnas = (practice.cnasDetails ?? {}) as Record<string, string>;
  return {
    ok: true as const,
    data: {
      physicians: team.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        specialty: m.specialty,
      })),
      availability: availability.map((a) => ({
        memberId: a.memberId,
        weekday: a.weekday,
        // Postgres TIME comes back as HH:MM:SS; the grid speaks HH:MM.
        startTime: a.startTime.slice(0, 5),
        endTime: a.endTime.slice(0, 5),
      })),
      visitTypes: types.map((t) => ({
        id: t.id,
        name: t.name,
        specialty: t.specialty,
        durationMin: t.durationMin,
        priceCents: t.priceCents,
        noteTemplateId: t.noteTemplateId,
        intakeTemplateId: t.intakeTemplateId,
      })),
      templates: templates.map((t) => ({ id: t.id, kind: t.kind, name: t.name })),
      cnas: {
        contracted: practice.cnasContracted,
        contractNumber: cnas.contractNumber ?? "",
        cui: cnas.cui ?? "",
      },
    },
  };
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const hoursSchema = z.object({
  memberId: z.uuid(),
  specialty: z.enum(SPECIALTY_VALUES),
  // One interval per weekday (0 = Monday) — the MVP grid.
  hours: z
    .array(
      z
        .object({
          weekday: z.number().int().min(0).max(6),
          startTime: z.string().regex(TIME_PATTERN),
          endTime: z.string().regex(TIME_PATTERN),
        })
        .refine((h) => h.startTime < h.endTime, {
          message: "Ora de final trebuie să fie după cea de început.",
        }),
    )
    .max(7),
});

// Replace-all weekly hours + specialty for one physician.
export async function savePhysicianSchedule(params: z.infer<typeof hoursSchema>) {
  const parsed = hoursSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează programul.");

  const member = await db1.query.members.findFirst({
    where: and(
      eq(members.id, parsed.data.memberId),
      eq(members.practiceId, ctx.practiceId),
    ),
  });
  if (!member || !isPhysician({ isAdmin: member.isAdmin, clinicalRole: member.role as ClinicalRole })) {
    return fail("GONE", "Medicul nu există în acest cabinet.");
  }

  await db1.transaction(async (tx) => {
    await tx
      .update(members)
      .set({ specialty: parsed.data.specialty })
      .where(eq(members.id, member.id));
    await tx
      .delete(memberAvailability)
      .where(eq(memberAvailability.memberId, member.id));
    if (parsed.data.hours.length > 0) {
      await tx.insert(memberAvailability).values(
        parsed.data.hours.map((h) => ({
          practiceId: ctx.practiceId,
          memberId: member.id,
          weekday: h.weekday,
          startTime: h.startTime,
          endTime: h.endTime,
        })),
      );
    }
  });

  return { ok: true as const };
}

const visitTypeSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2).max(120),
  specialty: z.enum(SPECIALTY_VALUES),
  durationMin: z.number().int().min(5).max(240),
  priceCents: z.number().int().min(0).max(10_000_00),
  noteTemplateId: z.uuid().nullable().optional(),
  intakeTemplateId: z.uuid().nullable().optional(),
});

export async function upsertVisitType(params: z.infer<typeof visitTypeSchema>) {
  const parsed = visitTypeSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează serviciile.");

  // Assigned templates must be the practice's own, of the right kind, and
  // not archived (TASK-077 — the flip side of "block archive while
  // assigned": an archived template can't be re-assigned either).
  const templateChecks = [
    parsed.data.noteTemplateId
      ? { templateId: parsed.data.noteTemplateId, kind: "clinical_note" as const }
      : null,
    parsed.data.intakeTemplateId
      ? { templateId: parsed.data.intakeTemplateId, kind: "previsit_intake" as const }
      : null,
  ].filter((c) => c !== null);
  for (const check of templateChecks) {
    const assignable = await validateAssignableTemplate(ctx.practiceId, check);
    if (!assignable.ok) return fail("VALIDATION", assignable.message);
  }

  const values = {
    name: parsed.data.name,
    specialty: parsed.data.specialty,
    durationMin: parsed.data.durationMin,
    priceCents: parsed.data.priceCents,
    noteTemplateId: parsed.data.noteTemplateId ?? null,
    intakeTemplateId: parsed.data.intakeTemplateId ?? null,
  };

  if (parsed.data.id) {
    const [updated] = await db1
      .update(visitTypes)
      .set(values)
      .where(
        and(eq(visitTypes.id, parsed.data.id), eq(visitTypes.practiceId, ctx.practiceId)),
      )
      .returning({ id: visitTypes.id });
    if (!updated) return fail("GONE", "Tipul de vizită nu există.");
    return { ok: true as const, data: { id: updated.id } };
  }

  const [created] = await db1
    .insert(visitTypes)
    .values({ practiceId: ctx.practiceId, ...values })
    .returning({ id: visitTypes.id });
  return { ok: true as const, data: { id: created.id } };
}

export async function deleteVisitType(params: { id: string }) {
  const parsed = z.object({ id: z.uuid() }).safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");
  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează serviciile.");

  await db1
    .delete(visitTypes)
    .where(and(eq(visitTypes.id, parsed.data.id), eq(visitTypes.practiceId, ctx.practiceId)));
  return { ok: true as const };
}

const cnasSchema = z.object({
  contracted: z.boolean(),
  contractNumber: z.string().trim().max(60).optional(),
  cui: z.string().trim().max(20).optional(),
});

export async function saveCnas(params: z.infer<typeof cnasSchema>) {
  const parsed = cnasSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Date CNAS invalide.");
  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează CNAS.");

  // Merge, don't overwrite: Setări → CNAS și semnătură stores more keys in
  // the same JSON (features/cnas/details.ts) than onboarding asks for.
  const current = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { cnasDetails: true },
  });
  const existing = (current?.cnasDetails ?? {}) as Record<string, unknown>;
  await db1
    .update(practices)
    .set({
      cnasContracted: parsed.data.contracted,
      cnasDetails: parsed.data.contracted
        ? {
            ...existing,
            contractNumber: parsed.data.contractNumber ?? "",
            cui: parsed.data.cui ?? "",
          }
        : null,
    })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true as const };
}

// Completion of "Program și servicii" (US-001): every physician has hours and
// at least one visit type exists → the wizard moves to its last step,
// "Abonament și plată". The practice becomes ACTIVE only once Stripe starts
// the subscription (src/features/billing/server/activation.ts). Where billing
// is not configured outside production (local dev, CI), there is no card
// step and the practice activates here.
export async function completeOnboarding() {
  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul finalizează configurarea.");

  const [physicians, availability, types, practice] = await Promise.all([
    db1.query.members.findMany({
      where: and(eq(members.practiceId, ctx.practiceId), eq(members.role, "physician")),
    }),
    db1.query.memberAvailability.findMany({
      where: eq(memberAvailability.practiceId, ctx.practiceId),
    }),
    db1.query.visitTypes.findMany({ where: eq(visitTypes.practiceId, ctx.practiceId) }),
    db1.query.practices.findFirst({ where: eq(practices.id, ctx.practiceId) }),
  ]);
  if (!practice) return fail("GONE", "Cabinetul nu există.");
  // Back on this step after reaching the card step: nothing to move.
  const reached = practice.onboardingState;
  if (reached === "billing" || reached === "active") {
    return { ok: true as const, data: { state: reached as "billing" | "active" } };
  }
  if (practice.onboardingState !== "operational") {
    return fail("CONFLICT", "Pașii se parcurg în ordine.");
  }

  const withHours = new Set(availability.map((a) => a.memberId));
  const missing = physicians.filter((p) => !withHours.has(p.id));
  if (missing.length > 0) {
    return fail(
      "CONFLICT",
      `Setați programul pentru: ${missing.map((m) => m.displayName).join(", ")}.`,
    );
  }
  if (types.length === 0) {
    return fail("CONFLICT", "Adăugați cel puțin un tip de vizită.");
  }

  const next = billingStepRequired() ? ("billing" as const) : ("active" as const);
  const moved = await db1
    .update(practices)
    .set({ onboardingState: next })
    .where(
      and(eq(practices.id, ctx.practiceId), eq(practices.onboardingState, "operational")),
    )
    .returning({ id: practices.id });
  if (moved.length > 0 && next === "active") {
    await emitPlatformEvent("onboarding.completed", { id: ctx.practiceId });
  }
  return { ok: true as const, data: { state: next } };
}
