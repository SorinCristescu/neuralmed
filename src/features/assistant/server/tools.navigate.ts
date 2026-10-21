import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { resolveScreen, type ScreenTarget } from "@/features/assistant/navigation/screens";
import { findOwnPatient, getSchedule } from "@/features/assistant/server/tools.read";
import type { PracticeContext } from "@/lib/auth/context";
import { audiencesForMember, canRead } from "@/lib/docs/audience";
import { shownInDeployment } from "@/lib/docs/deployment";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates } from "@/lib/db/tier1/schema";

// Navigation tools (docs/plans/asistent-ghid-si-navigare.md, step 3). Opening
// a screen changes nothing, so it happens at once, without a Confirmă card.
// The safety is structural, as in tools.read.ts:
//  - the href comes from the screen registry, never from the model;
//  - every record a link points at is re-checked against the doctor's own
//    scope (the same "own patient" rule as findOwnPatient), so a guessed or
//    injected id for a colleague's patient is refused, never opened;
//  - the finders return ids and display names only.

export type NavigateResult =
  | { kind: "navigate"; href: string; label: string }
  | { kind: "refused"; error: string };

const bucharestDay = (at: string | Date) =>
  new Date(at).toLocaleDateString("sv-SE", { timeZone: "Europe/Bucharest" });

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/** Patients of mine matching a name: ids for openScreen, names to disambiguate. */
export async function findPatientForNavigation(
  ctx: PracticeContext,
  input: { name: string },
): Promise<{ candidates: { patientId: string; fullName: string; lastVisitLocal: string }[] }> {
  const { candidates } = await findOwnPatient(ctx, input.name);
  return {
    candidates: candidates.map((c) => ({ patientId: c.id, fullName: c.fullName, lastVisitLocal: c.lastVisitLocal })),
  };
}

/** My appointments on a day (or the next two weeks), optionally for one patient. */
export async function findAppointment(
  ctx: PracticeContext,
  input: { dateIso?: string; patientName?: string },
): Promise<{
  candidates: { appointmentId: string; date: string; local: string; patientName: string | null; visitTypeName: string }[];
}> {
  const { items } = await getSchedule(ctx, {
    fromIso: input.dateIso,
    days: input.dateIso ? 1 : 14,
  });
  const wanted = input.patientName ? fold(input.patientName) : null;
  return {
    candidates: items
      .filter((i) => !wanted || (i.patientName !== null && fold(i.patientName).includes(wanted)))
      .slice(0, 8)
      .map((i) => ({
        appointmentId: i.appointmentId,
        date: bucharestDay(i.startsAt),
        local: i.local,
        patientName: i.patientName,
        visitTypeName: i.visitTypeName,
      })),
  };
}

async function ownPatientName(ctx: PracticeContext, patientId: string): Promise<string | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    async (tx) =>
      (await tx.execute(sql`
        select p.full_name from tier2.patients p
        where p.id = ${patientId}
          and exists (select 1 from tier2.visits v where v.patient_id = p.id and v.physician_id = ${ctx.memberId})
        limit 1
      `)) as unknown as { full_name: string }[],
  );
  return rows[0]?.full_name ?? null;
}

async function ownVisit(ctx: PracticeContext, visitId: string): Promise<boolean> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: visitId },
    async (tx) =>
      (await tx.execute(sql`
        select 1 as ok from tier2.visits where id = ${visitId} and physician_id = ${ctx.memberId} limit 1
      `)) as unknown as { ok: number }[],
  );
  return rows.length > 0;
}

async function ownAppointment(ctx: PracticeContext, appointmentId: string): Promise<boolean> {
  const rows = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function practiceForm(ctx: PracticeContext, formId: string): Promise<boolean> {
  const rows = await db1
    .select({ id: formTemplates.id })
    .from(formTemplates)
    .where(and(eq(formTemplates.id, formId), eq(formTemplates.practiceId, ctx.practiceId)))
    .limit(1);
  return rows.length > 0;
}

// Loaded on demand: the docs source is compiled by Next's MDX plugin, and the
// agent (with every test that loads it) should not pull it in for a turn
// that never opens a docs page.
async function readableDoc(ctx: PracticeContext, slug: string): Promise<string | null> {
  const { pageAudience, source } = await import("@/lib/docs/source");
  const page = source.getPage(slug.split("/"));
  if (!page || !shownInDeployment(page.url)) return null;
  return canRead(pageAudience(page.url), audiencesForMember(ctx)) ? page.data.title : null;
}

/** Re-check every record the link points at; the label gains the record's name. */
async function checkRecords(ctx: PracticeContext, target: ScreenTarget): Promise<NavigateResult> {
  const { records } = target;
  let label = target.label;
  if (records.patientId) {
    const name = await ownPatientName(ctx, records.patientId);
    if (!name) return { kind: "refused", error: "Pacientul nu este printre pacienții dumneavoastră." };
    label = `${name} · ${label}`;
  }
  if (records.visitId && !(await ownVisit(ctx, records.visitId))) {
    return { kind: "refused", error: "Consultația nu este a dumneavoastră." };
  }
  if (records.appointmentId && !(await ownAppointment(ctx, records.appointmentId))) {
    return { kind: "refused", error: "Programarea nu este în calendarul dumneavoastră." };
  }
  if (records.formId && !(await practiceForm(ctx, records.formId))) {
    return { kind: "refused", error: "Formularul nu există în acest cabinet." };
  }
  if (records.docSlug) {
    const title = await readableDoc(ctx, records.docSlug);
    if (!title) return { kind: "refused", error: "Pagina de documentație nu există." };
    label = `Documentație › ${title}`;
  }
  return { kind: "navigate", href: target.href, label };
}

export async function openScreen(
  ctx: PracticeContext,
  input: { screen: string; params?: Record<string, unknown> },
): Promise<NavigateResult> {
  const resolved = resolveScreen(ctx, input.screen, input.params ?? {});
  if (!resolved.ok) return { kind: "refused", error: resolved.error };
  return checkRecords(ctx, resolved.target);
}

export const NAVIGATE_TOOL_NAMES = new Set(["openScreen", "findPatientForNavigation", "findAppointment"]);

export async function executeNavigateTool(
  ctx: PracticeContext,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "openScreen":
      return openScreen(ctx, input as { screen: string; params?: Record<string, unknown> });
    case "findPatientForNavigation":
      return findPatientForNavigation(ctx, input as { name: string });
    case "findAppointment":
      return findAppointment(ctx, input as { dateIso?: string; patientName?: string });
    default:
      throw new Error(`unknown navigate tool: ${name}`);
  }
}
