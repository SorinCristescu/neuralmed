import "server-only";

import { inArray, sql } from "drizzle-orm";

import { readEmailCandidates } from "@/features/patients/server/account-candidates";
import { checkAnswers, decideLinks, groupByPerson, type LinkAnswer } from "@/features/portal/link-questions";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { logAccess } from "@/lib/db/audit/log";
import { runWithAuditedPortalAccount, runWithPatientContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// „Cine sunt acești pacienți?” (ticket #83): the people on the account's
// verified email that did not link by themselves (link-questions.ts), and
// the account's answer for each.

/** One question: a person, as the cabinets registered them. Never their contact data. */
export type LinkQuestion = { key: string; fullName: string; cabinets: string[] };

/** The people on the account's email still waiting for an answer. */
export async function listLinkQuestions(ctx: PatientPortalContext): Promise<LinkQuestion[]> {
  if (!ctx.email) return [];
  // Resolving the account first links what links by itself (session.ts).
  await runWithAuditedPortalAccount(ctx, { action: "portal.read", resourceTable: "tier2.patients" }, async () => null);
  const { ask } = await runWithPatientContext(ctx, async (tx) => {
    const onEmail = groupByPerson(await readEmailCandidates(tx, ctx.clerkUserId, ctx.email!));
    const holders = (await tx.execute(sql`
      select p.full_name from tier2.patient_account_link l join tier2.patients p on p.id = l.patient_id
      where l.clerk_user_id = ${ctx.clerkUserId} and l.relation = 'self'
    `)) as unknown as { full_name: string }[];
    return decideLinks(onEmail, holders.map((h) => h.full_name));
  });
  if (ask.length === 0) return [];
  const ids = [...new Set(ask.flatMap((p) => p.records.map((r) => r.practiceId)))];
  const names = new Map((await db1.select({ id: practices.id, name: practices.name }).from(practices).where(inArray(practices.id, ids))).map((r) => [r.id, r.name]));
  return ask.map((p) => ({
    key: p.records.map((r) => r.id).sort().join(","),
    fullName: p.fullName,
    cabinets: [...new Set(p.records.map((r) => names.get(r.practiceId) ?? "Cabinet"))],
  }));
}

export type AnswerResult = { ok: true } | { ok: false; error: string };

/**
 * Record the account's answers. Each record of a person goes through
 * tier2.portal_answer_link (0130), which accepts only a record on the
 * caller's verified email that nobody has bound. „Nu-l cunosc” also leaves
 * Recepția of that cabinet a task: the email on that Fișă is wrong.
 */
export async function answerLinkQuestions(
  ctx: PatientPortalContext,
  answers: { key: string; answer: LinkAnswer }[],
): Promise<AnswerResult> {
  if (!ctx.email) return { ok: false, error: "Contul nu are un email verificat." };
  const outcome = await runWithPatientContext(ctx, async (tx) => {
    const onEmail = groupByPerson(await readEmailCandidates(tx, ctx.clerkUserId, ctx.email!));
    const holder = (await tx.execute(sql`
      select 1 from tier2.patient_account_link where clerk_user_id = ${ctx.clerkUserId} and relation = 'self' limit 1
    `)) as unknown as unknown[];
    const byKey = new Map(onEmail.map((p) => [p.records.map((r) => r.id).sort().join(","), p]));
    const chosen = answers.flatMap((a) => (byKey.has(a.key) ? [{ person: byKey.get(a.key)!, answer: a.answer }] : []));
    const problem = checkAnswers(chosen.map((c) => c.answer), holder.length > 0);
    if (problem) return { ok: false as const, error: problem };

    const refused: { patientId: string; practiceId: string; fullName: string }[] = [];
    for (const { person, answer } of chosen) {
      for (const r of person.records) {
        const [row] = (await tx.execute(sql`select tier2.portal_answer_link(${r.id}, ${answer}) as ok`)) as unknown as { ok: boolean }[];
        if (row?.ok && answer === "unknown") refused.push({ patientId: r.id, practiceId: r.practiceId, fullName: person.fullName });
        if (row?.ok) await logAccess({ actorClerkId: ctx.clerkUserId, practiceId: r.practiceId, patientId: r.id, action: "link.write", resourceTable: "tier2.patients" });
      }
    }
    return { ok: true as const, refused };
  });
  if (!outcome.ok) return outcome;

  // One task per refused record, at its cabinet: correct the email on the Fișă.
  for (const r of outcome.refused) {
    await createSystemTask({
      practiceId: r.practiceId,
      assigneeRole: "assistant",
      source: "portal_link",
      patientId: r.patientId,
      detail: {
        patientId: r.patientId,
        reason: `Email greșit la pacient: ${r.fullName}`,
        details: `Titularul adresei ${ctx.email} spune că nu îl cunoaște pe acest pacient. Corectați emailul din fișă.`,
        patientPhone: null,
      },
    });
  }
  return { ok: true };
}
