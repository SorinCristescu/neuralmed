import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";

import {
  abortVisitForContext,
  createChunkUploadUrlForContext,
  endVisitForContext,
  getDraftForContext,
  startCaptureForContext,
  startManualVisitForContext,
  switchToManualForContext,
} from "@/features/scribe/server/capture";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";
import { storageAdmin } from "@/lib/storage/client";
import { VISIT_RECORDINGS_BUCKET } from "@/lib/capture/recorder";

// Real Supabase Storage when it is configured (local runs with .env.local);
// an in-memory store with the same calls where it is not (CI). The app code
// and this test share the same `storageAdmin`, so the chunk ledger, abort and
// switch-to-manual are exercised either way.
vi.mock("@/lib/storage/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/client")>();
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) return actual;
  const { memoryStorage } = await import("../helpers/memory-storage");
  return { ...actual, storageAdmin: memoryStorage() };
});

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
        // The AI scribe requires professional+ (TASK-065 gate).
        subscriptionTier: "professional",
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
    // `dispatchNonce` is half the Inngest idempotency key
    // (process-visit-recording.ts:114 — `visitId + ":" + dispatchNonce`), so
    // it is part of the contract, not incidental payload. The first dispatch
    // is the literal "initial"; a re-dispatch from processing.ts uses a fresh
    // UUID, which is what makes a retry a NEW run rather than a deduped no-op.
    expect(sent).toEqual([
      {
        name: "visit.ended",
        data: {
          visitId: firstVisitId,
          practiceId,
          physicianId: drId,
          dispatchNonce: "initial",
        },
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

  it("TASK-057: capture binds the day's appointment and getDraft surfaces its intake", async () => {
    // The previous test revoked the audio consent — grant a fresh one.
    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
        values (${patientId}, ${practiceId}, 'audio_recording', now(), 'in_office')
      `),
    );
    // The appointment needs a real member row (FK), plus an intake template
    // whose submitted response getDraft must surface in schema order.
    const [member] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Capture",
      })
      .returning({ id: members.id });
    const [intakeTmpl] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "previsit_intake",
        name: "Intake capture test",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    const [intakeVer] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId: intakeTmpl.id,
        version: 1,
        schema: {
          title: "Pre-consultație",
          locale: "ro",
          fields: [
            { key: "fumator", label: "Sunteți fumător?", type: "checkbox", required: false },
            { key: "simptom", label: "Simptom principal", type: "text", required: true },
          ],
        },
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });

    const startsAt = new Date(Date.now() + 3600_000); // 1h ahead — inside ±12h
    const [appt] = await db1
      .insert(appointments)
      .values({
        practiceId,
        physicianId: member.id,
        visitTypeId,
        patientRef: patientId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1800_000),
        status: "booked",
        channel: "staff",
      })
      .returning({ id: appointments.id });

    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.intake_responses
          (practice_id, appointment_ref, template_version_id, responses)
        values (${practiceId}, ${appt.id}, ${intakeVer.id},
                ${JSON.stringify({ fumator: true, simptom: "durere în piept" })}::jsonb)
      `),
    );

    // Plan Pas 5: the same appointment also carries a signed consent and the
    // standard questionnaire, both answered BEFORE the cabinet's own one. The
    // consent stays out of the visit; the standard questionnaire reads last.
    const extra = async (kind: string, name: string, starterKey: string | null, key: string) => {
      const [t] = await db1
        .insert(formTemplates)
        .values({ practiceId, kind, name, status: "active", currentVersion: 1, sourceStarterKey: starterKey })
        .returning({ id: formTemplates.id });
      const [ver] = await db1
        .insert(formTemplateVersions)
        .values({
          templateId: t.id,
          version: 1,
          schema: { title: name, locale: "ro", fields: [{ key, label: name, type: "text", required: false }] },
          publishedAt: new Date(),
        })
        .returning({ id: formTemplateVersions.id });
      await runWithPracticeContext(ctx(), async (tx) => {
        const [a] = (await tx.execute(sql`
          insert into tier2.form_assignment
            (patient_id, practice_id, appointment_ref, form_template_ref, form_template_version, reason,
             status, is_consent, completed_at, completed_by, channel)
          values (${patientId}, ${practiceId}, ${appt.id}, ${t.id}, 1, 'first_visit',
                  'completed', ${kind === "consent"}, now(), 'patient', 'link')
          returning id
        `)) as unknown as { id: string }[];
        await tx.execute(sql`
          insert into tier2.intake_responses
            (practice_id, appointment_ref, assignment_ref, template_version_id, responses, submitted_at)
          values (${practiceId}, ${appt.id}, ${a.id}, ${ver.id},
                  ${JSON.stringify({ [key]: "răspuns" })}::jsonb, now() - interval '1 hour')
        `);
      });
    };
    await extra("consent", "Consimțământ GDPR", "consent_gdpr_health_data", "accept");
    await extra("previsit_intake", "Chestionar de pre-consultație", "intake_generic", "motivul_vizitei");

    const started = await startCaptureForContext(ctx(), { patientId, visitTypeId });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const vrows = await runWithPracticeContext(ctx(), async (tx) =>
      (await tx.execute(sql`
        select appointment_id from tier2.visits where id = ${started.visitId}
      `)) as unknown as { appointment_id: string | null }[],
    );
    expect(vrows[0].appointment_id).toBe(appt.id);

    const draft = await getDraftForContext(ctx(), { visitId: started.visitId });
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      // Questionnaires only, the cabinet's own first, the standard one last.
      expect(draft.data.intakes.map((q) => q.title)).toEqual([
        "Intake capture test",
        "Chestionar de pre-consultație",
      ]);
      const [own] = draft.data.intakes;
      expect(own.values).toMatchObject({
        fumator: true,
        simptom: "durere în piept",
      });
      // Schema order preserved — the panel renders fields in this order.
      expect(own.schema.fields.map((f) => f.key)).toEqual([
        "fumator",
        "simptom",
      ]);
    }

    // Tidy: end it so only firstVisitId stays in_progress for later tests.
    await endVisitForContext(ctx(), { visitId: started.visitId }, async () => {});

    // Ending the consultation closes the appointment it was started from.
    const [closed] = await db1
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, appt.id));
    expect(closed.status).toBe("completed");
  });

  it("ABORT (0077): deletes the audio, closes as aborted, and nothing can follow it", async () => {
    // The previous test left an active audio consent behind.
    const started = await startCaptureForContext(ctx(), { patientId, visitTypeId });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const visitId = started.visitId;

    // One real chunk in storage, through the same signed-URL path the browser uses.
    const url = await createChunkUploadUrlForContext(ctx(), {
      visitId,
      chunkIndex: 0,
      mimeType: "audio/webm",
    });
    expect(url.ok).toBe(true);
    if (!url.ok) return;
    const { error: uploadError } = await storageAdmin.storage
      .from(VISIT_RECORDINGS_BUCKET)
      .uploadToSignedUrl(url.path, url.token, new Blob([new Uint8Array(64)], { type: "audio/webm" }), {
        contentType: "audio/webm",
      });
    expect(uploadError).toBeNull();

    // Another physician cannot abort someone else's capture.
    const foreign = await abortVisitForContext(ctx(otherDr), { visitId });
    expect(foreign.ok).toBe(false);

    const result = await abortVisitForContext(ctx(), { visitId });
    expect(result).toEqual({ ok: true, deletedChunks: 1 });

    const { data: left } = await storageAdmin.storage
      .from(VISIT_RECORDINGS_BUCKET)
      .list(`${practiceId}/${visitId}`);
    expect(left ?? []).toHaveLength(0);

    const rows = await runWithPracticeContext(ctx(), async (tx) =>
      (await tx.execute(sql`
        select v.status, v.ended_at is not null as ended,
               (select count(*)::int from tier2.recordings r where r.visit_id = v.id) as recordings
        from tier2.visits v where v.id = ${visitId}
      `)) as unknown as { status: string; ended: boolean; recordings: number }[],
    );
    expect(rows).toEqual([{ status: "aborted", ended: true, recordings: 0 }]);

    // Closed for good: no new chunk is signed, the visit cannot be ended (so
    // visit.ended — and transcription — never fires), and a second abort is GONE.
    const lateUpload = await createChunkUploadUrlForContext(ctx(), {
      visitId,
      chunkIndex: 1,
      mimeType: "audio/webm",
    });
    expect(lateUpload.ok).toBe(false);
    const sent: unknown[] = [];
    const end = await endVisitForContext(ctx(), { visitId }, async (e) => {
      sent.push(e);
    });
    expect(end.ok).toBe(false);
    expect(sent).toEqual([]);
    const again = await abortVisitForContext(ctx(), { visitId });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("GONE");
  });

  it("SWITCH TO MANUAL: audio deleted, visit stays open without a recording", async () => {
    const started = await startCaptureForContext(ctx(), { patientId, visitTypeId });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const visitId = started.visitId;

    const url = await createChunkUploadUrlForContext(ctx(), {
      visitId,
      chunkIndex: 0,
      mimeType: "audio/webm",
    });
    expect(url.ok).toBe(true);
    if (!url.ok) return;
    await storageAdmin.storage
      .from(VISIT_RECORDINGS_BUCKET)
      .uploadToSignedUrl(url.path, url.token, new Blob([new Uint8Array(64)], { type: "audio/webm" }), {
        contentType: "audio/webm",
      });

    expect((await switchToManualForContext(ctx(otherDr), { visitId })).ok).toBe(false);
    const result = await switchToManualForContext(ctx(), { visitId });
    expect(result).toEqual({ ok: true, deletedChunks: 1 });

    const { data: left } = await storageAdmin.storage
      .from(VISIT_RECORDINGS_BUCKET)
      .list(`${practiceId}/${visitId}`);
    expect(left ?? []).toHaveLength(0);

    const draft = await getDraftForContext(ctx(), { visitId });
    expect(draft.ok && draft.data.visit.status).toBe("in_progress");
    expect(draft.ok && draft.data.visit.hasRecording).toBe(false);

    // A stale capture tab can no longer upload audio to it.
    const late = await createChunkUploadUrlForContext(ctx(), {
      visitId,
      chunkIndex: 1,
      mimeType: "audio/webm",
    });
    expect(late.ok).toBe(false);

    // Tidy: close it so later tests see no extra open visit.
    await abortVisitForContext(ctx(), { visitId });
  });

  it("MANUAL VISIT: opens without audio consent and without a recording", async () => {
    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        update tier2.consents set revoked_at = now()
        where patient_id = ${patientId} and kind = 'audio_recording'
          and revoked_at is null
      `),
    );
    const started = await startManualVisitForContext(ctx(), { patientId, visitTypeId });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const draft = await getDraftForContext(ctx(), { visitId: started.visitId });
    expect(draft.ok && draft.data.visit.status).toBe("in_progress");
    expect(draft.ok && draft.data.visit.hasRecording).toBe(false);

    const upload = await createChunkUploadUrlForContext(ctx(), {
      visitId: started.visitId,
      chunkIndex: 0,
      mimeType: "audio/webm",
    });
    expect(upload.ok).toBe(false);

    await abortVisitForContext(ctx(), { visitId: started.visitId });
  });

  afterAll(async () => {
    // tier2 first (visits/consents lock the patient), then the tier1
    // practice cascade (templates, versions, visit types).
    // Hand the connection string to postgres() whole — the hand-parse this
    // replaces passed a percent-encoded password through as a literal and
    // failed auth every time (see tier2-core.test.ts for the full note).
    const { default: postgres } = await import("postgres");
    const url = process.env.DATABASE_URL_ADMIN;
    if (!url) return;
    const admin = postgres(url, { prepare: false, max: 1 });
    try {
      await admin`delete from tier2.visits where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier2.intake_responses where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier2.consents where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier2.patients where id = ${patientId}::uuid`;
      await admin`delete from audit.access_log where practice_id = ${practiceId}::uuid`;
      await admin`delete from tier1.practices where id = ${practiceId}::uuid`;
    } finally {
      await admin.end();
    }
  }, 30_000);
});
