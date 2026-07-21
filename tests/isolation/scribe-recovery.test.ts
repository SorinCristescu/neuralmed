import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { retryProcessingForContext } from "@/features/scribe/server/processing";
import { runStuckVisitSweep } from "@/inngest/sweep-stuck-visits";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// TASK-076 chaos coverage (PRD § Edge Cases — Scribe, "stuck > 30 min"
// row): the sweep flags exactly the visits the pipeline abandoned — nothing
// healthy, nothing already flagged, nothing finished — and the retry action
// re-arms ONLY flagged, owned visits with a fresh dispatch nonce.

const drId = randomUUID();
const otherDr = randomUUID();
const patientId = randomUUID();

let practiceId = "";
let versionV1 = "";

// The chaos cast, one visit per scenario.
const stuckProcessing = randomUUID(); // flagged by sweep
const freshProcessing = randomUUID(); // too recent — untouched
const alreadyFlagged = randomUUID(); // error already set — not overwritten
const finished = randomUUID(); // draft_ready — out of scope
const lostEvent = randomUUID(); // 'ended' with no pipeline — flagged

const ctx = (memberId = drId): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

const ORIGINAL_ERROR = "Eroare originală de pipeline.";

async function visitState(id: string) {
  const rows = await runWithPracticeContext(ctx(), async (tx) =>
    (await tx.execute(sql`
      select status, processing_error from tier2.visits where id = ${id}
    `)) as unknown as { status: string; processing_error: string | null }[],
  );
  return rows[0];
}

describe("scribe recovery (stuck sweep + retry)", () => {
  it("seeds a practice with visits in every chaos state", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Recovery",
        specialty: "cardiologie",
        subscriptionTier: "professional",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă test recovery",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    const [v1] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId: template.id,
        version: 1,
        schema: { title: "v1", locale: "ro", fields: [] },
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });
    versionV1 = v1.id;
    await db1.insert(visitTypes).values({
      practiceId,
      name: "Consultație test",
      specialty: "cardiologie",
      noteTemplateId: template.id,
    });

    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient Recovery', ${practiceId})
      `),
    );

    const seed = (
      id: string,
      status: string,
      endedAgoMin: number,
      error: string | null,
      physician = drId,
    ) =>
      runWithPracticeContext(ctx(), (tx) =>
        tx.execute(sql`
          insert into tier2.visits
            (id, practice_id, patient_id, physician_id,
             note_template_version_id, status, ended_at, processing_error)
          values
            (${id}, ${practiceId}, ${patientId}, ${physician}, ${versionV1},
             ${status}, now() - make_interval(mins => ${endedAgoMin}), ${error})
        `),
      );

    await seed(stuckProcessing, "processing", 60, null);
    await seed(freshProcessing, "processing", 5, null);
    await seed(alreadyFlagged, "processing", 60, ORIGINAL_ERROR);
    await seed(finished, "draft_ready", 60, null);
    await seed(lostEvent, "ended", 60, null, otherDr);
    expect(practiceId).toBeTruthy();
  });

  it("SWEEP flags only the abandoned visits and notifies each physician once", async () => {
    const notified: string[] = [];
    const result = await runStuckVisitSweep({
      practiceIds: [practiceId],
      notify: async (input) => {
        notified.push(input.physicianId);
      },
    });

    expect(result.flagged).toBe(2);
    // Two different physicians own the two stuck visits → one nudge each.
    expect(notified.sort()).toEqual([drId, otherDr].sort());

    expect((await visitState(stuckProcessing)).processing_error).toContain(
      "reîncercați procesarea",
    );
    expect((await visitState(lostEvent)).processing_error).toContain(
      "reîncercați procesarea",
    );
    expect((await visitState(freshProcessing)).processing_error).toBeNull();
    expect((await visitState(alreadyFlagged)).processing_error).toBe(
      ORIGINAL_ERROR,
    );
    expect((await visitState(finished)).processing_error).toBeNull();
  });

  it("sweep is idempotent — a second pass finds nothing new", async () => {
    const result = await runStuckVisitSweep({
      practiceIds: [practiceId],
      notify: async () => {},
    });
    expect(result.flagged).toBe(0);
  });

  it("RETRY re-arms a flagged visit and emits visit.ended with a fresh nonce", async () => {
    const events: { name: string; data: Record<string, string> }[] = [];
    const result = await retryProcessingForContext(
      ctx(),
      { visitId: stuckProcessing },
      async (event) => {
        events.push(event);
      },
    );
    expect(result.ok).toBe(true);

    const state = await visitState(stuckProcessing);
    expect(state.status).toBe("ended");
    expect(state.processing_error).toBeNull();

    expect(events).toHaveLength(1);
    expect(events[0].name).toBe("visit.ended");
    expect(events[0].data.visitId).toBe(stuckProcessing);
    // The nonce is what defeats Inngest's 24h idempotency window.
    expect(events[0].data.dispatchNonce).toBeTruthy();
    expect(events[0].data.dispatchNonce).not.toBe("initial");
  });

  it("retry refuses a healthy in-flight visit (no processing_error)", async () => {
    const result = await retryProcessingForContext(
      ctx(),
      { visitId: freshProcessing },
      async () => {
        throw new Error("must not emit");
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });

  it("retry refuses another physician's flagged visit", async () => {
    // lostEvent belongs to otherDr; drId must not be able to re-arm it.
    const result = await retryProcessingForContext(
      ctx(drId),
      { visitId: lostEvent },
      async () => {
        throw new Error("must not emit");
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });

  it("a failed emit restores the flag instead of leaving the visit healthy-looking", async () => {
    const result = await retryProcessingForContext(
      ctx(otherDr),
      { visitId: lostEvent },
      async () => {
        throw new Error("inngest down");
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("CONFLICT");

    const state = await visitState(lostEvent);
    expect(state.status).toBe("ended");
    expect(state.processing_error).toContain("Reîncercarea nu a pornit");
  });
});
