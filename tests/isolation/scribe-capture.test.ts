import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import {
  createChunkUploadUrlForContext,
  endVisitForContext,
  getDraftForContext,
  startCaptureForContext,
} from "@/features/scribe/server/capture";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// TASK-033 verification (live DB): the consent gate blocks capture without
// an active audio_recording consent, and the visit snapshots the note
// template version that is current at capture start — later publishes must
// not touch it (PRD Edge: "Publish while a visit is mid-extraction").

const drId = randomUUID();
const otherDr = randomUUID();
const patientId = randomUUID();

let practiceId = "";
let visitTypeId = "";
let templateId = "";
let versionV1 = "";
let firstVisitId = "";

const ctx = (memberId = drId): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

const SCHEMA_V = (title: string) => ({ title, locale: "ro", fields: [] });

describe("scribe capture (consent gate + version snapshot)", () => {
  it("seeds tier1: practice, published note template, visit type", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Scribe",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă test scribe",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    templateId = template.id;

    const [v1] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId,
        version: 1,
        schema: SCHEMA_V("v1"),
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });
    versionV1 = v1.id;

    const [vt] = await db1
      .insert(visitTypes)
      .values({
        practiceId,
        name: "Consultație test",
        specialty: "cardiologie",
        noteTemplateId: templateId,
      })
      .returning({ id: visitTypes.id });
    visitTypeId = vt.id;

    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient Scribe', ${practiceId})
      `),
    );
    expect(practiceId && versionV1 && visitTypeId).toBeTruthy();
  });

  it("CONSENT GATE: capture is refused without audio consent, no visit row leaks", async () => {
    const result = await startCaptureForContext(ctx(), {
      patientId,
      visitTypeId,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("CONSENT_MISSING");

    const visits = await runWithPracticeContext(ctx(), async (tx) =>
      (await tx.execute(
        sql`select id from tier2.visits where patient_id = ${patientId}`,
      )) as unknown as { id: string }[],
    );
    expect(visits).toHaveLength(0);
  });

  it("with consent granted, capture starts and snapshots the CURRENT version", async () => {
    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
        values (${patientId}, ${practiceId}, 'audio_recording', now(), 'in_office')
      `),
    );

    const result = await startCaptureForContext(ctx(), {
      patientId,
      visitTypeId,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    firstVisitId = result.visitId;

    const rows = await runWithPracticeContext(ctx(), async (tx) =>
      (await tx.execute(sql`
        select v.note_template_version_id, v.status, r.status as rec_status,
               r.storage_path
        from tier2.visits v
        join tier2.recordings r on r.visit_id = v.id
        where v.id = ${firstVisitId}
      `)) as unknown as {
        note_template_version_id: string;
        status: string;
        rec_status: string;
        storage_path: string;
      }[],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].note_template_version_id).toBe(versionV1);
    expect(rows[0].status).toBe("in_progress");
    expect(rows[0].rec_status).toBe("uploading");
    expect(rows[0].storage_path).toBe(`${practiceId}/${firstVisitId}`);
  });

  it("VERSION SNAPSHOT: publishing v2 does not move the in-flight visit; new captures get v2", async () => {
    const [v2] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId,
        version: 2,
        schema: SCHEMA_V("v2"),
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });
    await db1
      .update(formTemplates)
      .set({ currentVersion: 2 })
      .where(eq(formTemplates.id, templateId));

    const inFlight = await runWithPracticeContext(ctx(), async (tx) =>
      (await tx.execute(sql`
        select note_template_version_id from tier2.visits where id = ${firstVisitId}
      `)) as unknown as { note_template_version_id: string }[],
    );
    expect(inFlight[0].note_template_version_id).toBe(versionV1);

    const second = await startCaptureForContext(ctx(), { patientId, visitTypeId });
    expect(second.ok).toBe(true);
    if (second.ok) {
      const rows = await runWithPracticeContext(ctx(), async (tx) =>
        (await tx.execute(sql`
          select note_template_version_id from tier2.visits where id = ${second.visitId}
        `)) as unknown as { note_template_version_id: string }[],
      );
      expect(rows[0].note_template_version_id).toBe(v2.id);
      // Tidy: end it so only firstVisitId stays in_progress.
      await endVisitForContext(ctx(), { visitId: second.visitId }, async () => {});
    }
  });

  // Needs real Supabase Storage — skipped on the CI shadow DB.
  it.skipIf(!process.env.SUPABASE_SECRET_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL)(
    "chunk upload URLs are issued only for the owner's in-progress visit",
    async () => {
    const ok = await createChunkUploadUrlForContext(ctx(), {
      visitId: firstVisitId,
      chunkIndex: 0,
      mimeType: "audio/mp4",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.path).toBe(`${practiceId}/${firstVisitId}/chunk-000.m4a`);
      expect(ok.token).toBeTruthy();
    }

    const foreign = await createChunkUploadUrlForContext(ctx(otherDr), {
      visitId: firstVisitId,
      chunkIndex: 1,
      mimeType: "audio/mp4",
    });
    expect(foreign.ok).toBe(false);
  },
  );

  it("endVisit transitions once, emits IDs only, and rolls back on event failure", async () => {
    // Event-send failure → status rolled back for retry.
    await expect(
      endVisitForContext(ctx(), { visitId: firstVisitId }, async () => {
        throw new Error("inngest down");
      }),
    ).rejects.toThrow("inngest down");
    const afterFail = await getDraftForContext(ctx(), { visitId: firstVisitId });
    expect(afterFail.ok && afterFail.data.visit.status).toBe("in_progress");

    // Success path: capture the emitted event, assert IDs only.
    const sent: { name: string; data: Record<string, string> }[] = [];
    const result = await endVisitForContext(
      ctx(),
      { visitId: firstVisitId },
      async (event) => {
        sent.push(event);
      },
    );
    expect(result.ok).toBe(true);
    expect(sent).toEqual([
      {
        name: "visit.ended",
        data: { visitId: firstVisitId, practiceId, physicianId: drId },
      },
    ]);

    // Idempotence: a second end is refused.
    const again = await endVisitForContext(ctx(), { visitId: firstVisitId }, async () => {});
    expect(again.ok).toBe(false);
  });

  it("a REVOKED consent blocks capture (FR-007: granted AND unrevoked)", async () => {
    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        update tier2.consents set revoked_at = now()
        where patient_id = ${patientId} and kind = 'audio_recording'
          and revoked_at is null
      `),
    );
    const result = await startCaptureForContext(ctx(), {
      patientId,
      visitTypeId,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("CONSENT_MISSING");
  });

  it("getDraft is physician-scoped and exposes the stable seam", async () => {
    const mine = await getDraftForContext(ctx(), { visitId: firstVisitId });
    expect(mine.ok).toBe(true);
    if (mine.ok) {
      expect(mine.data.visit.status).toBe("ended");
      expect(mine.data.visit.noteTemplateVersionId).toBe(versionV1);
      expect(mine.data.draft).toBeNull();
    }

    const foreign = await getDraftForContext(ctx(otherDr), {
      visitId: firstVisitId,
    });
    expect(foreign.ok).toBe(false);
  });

  afterAll(async () => {
    // tier2 first (visits/consents lock the patient), then the tier1
    // practice cascade (templates, versions, visit types).
    const { default: postgres } = await import("postgres");
    const url = process.env.DATABASE_URL_ADMIN;
    if (!url) return;
    const stripped = url.replace(/^postgres(ql)?:\/\//, "");
    const at = stripped.lastIndexOf("@");
    const [user, ...passParts] = stripped.slice(0, at).split(":");
    const [hostPort, database] = stripped.slice(at + 1).split("/");
    const [host, port] = hostPort.split(":");
    const admin = postgres({
      host,
      port: Number(port ?? 5432),
      database: database?.split("?")[0] ?? "postgres",
      username: user,
      password: passParts.join(":"),
      prepare: false,
    });
    try {
      await admin`delete from tier2.visits where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier2.consents where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier2.patients where id = ${patientId}::uuid`;
      await admin`delete from audit.access_log where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier1.practices where id = ${practiceId}::uuid`;
    } finally {
      await admin.end();
    }
  }, 30_000);
});
