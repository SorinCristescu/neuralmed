import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, visitTypes } from "@/lib/db/tier1/schema";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { storageAdmin } from "@/lib/storage/client";
import { inngest } from "@/inngest/client";

// Visit lifecycle core (TASK-033, PRD § API — scribe). Context-explicit so
// the consent gate and version snapshotting are provable in isolation tests
// against the live DB; actions.ts wraps these with Clerk resolution + Zod.
//
// Design points:
//   * Consent gate (FR-007): the audio_recording consent check and the
//     visit INSERT run in ONE transaction — a revocation racing the check
//     cannot slip a capture through.
//   * Version snapshot: the visit stores the note template VERSION id that
//     is current at capture start; later publishes never touch it (FR/Edge:
//     "Publish while a visit is mid-extraction on the old version").
//   * Events carry IDs only, never PHI (src/inngest/client.ts convention).

// Bucket name lives in the client-safe recorder module (the browser needs it
// for uploadToSignedUrl); re-exported here for the server-side callers.
import { VISIT_RECORDINGS_BUCKET } from "@/lib/capture/recorder";

export { VISIT_RECORDINGS_BUCKET };

export type CaptureFailure = {
  code: "CONSENT_MISSING" | "GONE" | "VALIDATION" | "CONFLICT";
  message: string;
};

export type StartCaptureResult =
  | { ok: true; visitId: string; recordingId: string }
  | { ok: false; error: CaptureFailure };

const failure = (
  code: CaptureFailure["code"],
  message: string,
): { ok: false; error: CaptureFailure } => ({ ok: false, error: { code, message } });

// Resolve the visit type's note template to its CURRENT PUBLISHED version.
async function resolveNoteTemplateVersion(
  practiceId: string,
  visitTypeId: string,
): Promise<{ versionId: string } | { error: CaptureFailure }> {
  const [vt] = await db1
    .select({ noteTemplateId: visitTypes.noteTemplateId })
    .from(visitTypes)
    .where(and(eq(visitTypes.id, visitTypeId), eq(visitTypes.practiceId, practiceId)))
    .limit(1);
  if (!vt) {
    return { error: { code: "GONE", message: "Tipul de vizită nu există." } };
  }
  if (!vt.noteTemplateId) {
    return {
      error: {
        code: "VALIDATION",
        message:
          "Tipul de vizită nu are un formular de notă clinică asociat — configurați-l în Organizație.",
      },
    };
  }

  const [version] = await db1
    .select({
      versionId: formTemplateVersions.id,
    })
    .from(formTemplates)
    .innerJoin(
      formTemplateVersions,
      and(
        eq(formTemplateVersions.templateId, formTemplates.id),
        eq(formTemplateVersions.version, formTemplates.currentVersion),
      ),
    )
    .where(
      and(
        eq(formTemplates.id, vt.noteTemplateId),
        eq(formTemplates.practiceId, practiceId),
      ),
    )
    .limit(1);
  if (!version) {
    return {
      error: {
        code: "VALIDATION",
        message: "Formularul de notă al tipului de vizită nu este publicat.",
      },
    };
  }
  return { versionId: version.versionId };
}

export async function startCaptureForContext(
  ctx: PracticeContext,
  params: { patientId: string; visitTypeId: string },
): Promise<StartCaptureResult> {
  const resolved = await resolveNoteTemplateVersion(
    ctx.practiceId,
    params.visitTypeId,
  );
  if ("error" in resolved) return { ok: false, error: resolved.error };

  try {
    const result = await runWithAuditedPracticeContext(
      ctx,
      {
        action: "visit.write",
        patientId: params.patientId,
        resourceTable: "tier2.visits",
      },
      async (tx) => {
        // Consent gate INSIDE the transaction (FR-007). FOR SHARE locks the
        // consent row so a concurrent revokeConsent UPDATE waits until this
        // capture commits — at READ COMMITTED a bare SELECT would let a
        // racing revoke slip between check and INSERT.
        const consent = (await tx.execute(sql`
          select id from tier2.consents
          where patient_id = ${params.patientId}
            and kind = 'audio_recording' and revoked_at is null
          limit 1
          for share
        `)) as unknown as { id: string }[];
        if (consent.length === 0) return null;

        const [visit] = (await tx.execute(sql`
          insert into tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id,
             status, started_at)
          values (${ctx.practiceId}, ${ctx.memberId}, ${params.patientId},
                  ${resolved.versionId}, 'in_progress', now())
          returning id
        `)) as unknown as { id: string }[];

        const [recording] = (await tx.execute(sql`
          insert into tier2.recordings
            (visit_id, practice_id, physician_id, storage_path, status)
          values (${visit.id}, ${ctx.practiceId}, ${ctx.memberId},
                  ${ctx.practiceId + "/" + visit.id}, 'uploading')
          returning id
        `)) as unknown as { id: string }[];

        return { visitId: visit.id, recordingId: recording.id };
      },
    );

    if (!result) {
      return failure(
        "CONSENT_MISSING",
        "Pacientul nu are consimțământ de înregistrare audio — colectați-l din fișa pacientului.",
      );
    }
    return { ok: true, ...result };
  } catch (err) {
    for (let e: unknown = err; e instanceof Error; e = e.cause) {
      if (e.message.includes("row-level security")) {
        return failure(
          "GONE",
          "Pacientul nu există sau nu este legat de cabinet.",
        );
      }
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// chunk upload URLs — one per 60s segment (FR-006), tenancy-prefixed
// ---------------------------------------------------------------------------

const CHUNK_MIME: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

let bucketReady = false;

async function ensureBucket() {
  if (bucketReady) return;
  const { error } = await storageAdmin.storage.createBucket(
    VISIT_RECORDINGS_BUCKET,
    {
      public: false,
      fileSizeLimit: "25MB",
      allowedMimeTypes: Object.keys(CHUNK_MIME),
    },
  );
  if (error && !/already exists/i.test(error.message)) {
    throw new Error(`visit-recordings bucket: ${error.message}`);
  }
  bucketReady = true;
}

export async function createChunkUploadUrlForContext(
  ctx: PracticeContext,
  params: { visitId: string; chunkIndex: number; mimeType: string },
): Promise<
  | { ok: true; path: string; token: string }
  | { ok: false; error: CaptureFailure }
> {
  const ext = CHUNK_MIME[params.mimeType];
  if (!ext || params.chunkIndex < 0 || params.chunkIndex > 999) {
    return failure("VALIDATION", "Parametri invalizi.");
  }

  // The visit must be the caller's own, still capturing.
  const visit = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "recording.write",
      resourceTable: "tier2.recordings",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id from tier2.visits
        where id = ${params.visitId}
          and physician_id = ${ctx.memberId}
          and status = 'in_progress'
        limit 1
      `)) as unknown as { id: string }[],
  );
  if (visit.length === 0) {
    return failure("GONE", "Vizita nu există sau nu mai este în desfășurare.");
  }

  await ensureBucket();
  const path = `${ctx.practiceId}/${params.visitId}/chunk-${String(params.chunkIndex).padStart(3, "0")}.${ext}`;
  const { data, error } = await storageAdmin.storage
    .from(VISIT_RECORDINGS_BUCKET)
    .createSignedUploadUrl(path);
  if (error) return failure("CONFLICT", error.message);

  return { ok: true, path, token: data.token };
}

// ---------------------------------------------------------------------------
// recording state — the server-authoritative chunk ledger. Local chunk
// indices live in localStorage, so resuming on ANOTHER device would restart
// at 0 and collide with uploaded paths; the client seeds its index from
// nextIndex before recording (TASK-034).
// ---------------------------------------------------------------------------

export async function getRecordingStateForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<
  | { ok: true; uploadedCount: number; nextIndex: number }
  | { ok: false; error: CaptureFailure }
> {
  const visit = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "recording.read",
      resourceTable: "tier2.recordings",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as { id: string }[],
  );
  if (visit.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }

  await ensureBucket();
  const { data, error } = await storageAdmin.storage
    .from(VISIT_RECORDINGS_BUCKET)
    .list(`${ctx.practiceId}/${params.visitId}`, { limit: 1000 });
  if (error) return failure("CONFLICT", error.message);

  const indices = (data ?? [])
    .map((f) => /^chunk-(\d{3})\./.exec(f.name)?.[1])
    .filter((m): m is string => m != null)
    .map(Number);
  return {
    ok: true,
    uploadedCount: indices.length,
    nextIndex: indices.length === 0 ? 0 : Math.max(...indices) + 1,
  };
}

// ---------------------------------------------------------------------------
// endVisit — status transition + visit.ended event (IDs only)
// ---------------------------------------------------------------------------

export async function endVisitForContext(
  ctx: PracticeContext,
  params: { visitId: string },
  sendEvent: (event: {
    name: string;
    data: Record<string, string>;
  }) => Promise<unknown> = (event) => inngest.send(event),
): Promise<{ ok: true } | { ok: false; error: CaptureFailure }> {
  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "visit.write",
      resourceTable: "tier2.visits",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.visits
        set status = 'ended', ended_at = now()
        where id = ${params.visitId} and status = 'in_progress'
        returning id
      `)) as unknown as { id: string }[],
  );
  if (updated.length === 0) {
    return failure(
      "GONE",
      "Vizita nu există, nu vă aparține sau a fost deja încheiată.",
    );
  }

  try {
    // IDs only — the pipeline (TASK-039) fetches everything else itself.
    // physicianId lets the worker rebuild the physician-scoped RLS context
    // without a bootstrap read it has no context to perform.
    await sendEvent({
      name: "visit.ended",
      data: {
        visitId: params.visitId,
        practiceId: ctx.practiceId,
        physicianId: ctx.memberId,
      },
    });
  } catch (err) {
    // Roll the transition back so the physician can retry — until the
    // TASK-039 stuck-visit sweep exists, a lost event would strand the
    // visit in 'ended' with no pipeline run.
    await runWithAuditedPracticeContext(
      ctx,
      {
        action: "visit.write",
        resourceTable: "tier2.visits",
        resourceId: params.visitId,
      },
      (tx) =>
        tx.execute(sql`
          update tier2.visits
          set status = 'in_progress', ended_at = null
          where id = ${params.visitId} and status = 'ended'
        `),
    );
    throw err;
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// getDraft — the review-surface read (physician-scoped via RLS). Returns the
// pipeline's note_drafts row once it exists (TASK-039); TASK-040's review UI
// renders draft.fields against the visit's schema version.
// ---------------------------------------------------------------------------

export type VisitDraftView = {
  visit: {
    id: string;
    patientId: string;
    patientName: string;
    status: string;
    noteTemplateVersionId: string;
    processingError: string | null;
    startedAt: string | null;
    endedAt: string | null;
  };
  draft: {
    id: string;
    fields: unknown;
    createdAt: string;
  } | null;
};

export async function getDraftForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<
  { ok: true; data: VisitDraftView } | { ok: false; error: CaptureFailure }
> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "visit.read",
      resourceTable: "tier2.visits",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select v.id, v.patient_id, p.full_name, v.status,
               v.note_template_version_id, v.processing_error,
               v.started_at, v.ended_at,
               d.id as draft_id, d.fields as draft_fields,
               d.created_at as draft_created_at
        from tier2.visits v
        join tier2.patients p on p.id = v.patient_id
        left join tier2.note_drafts d on d.visit_id = v.id
        where v.id = ${params.visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        id: string;
        patient_id: string;
        full_name: string;
        status: string;
        note_template_version_id: string;
        processing_error: string | null;
        started_at: string | null;
        ended_at: string | null;
        draft_id: string | null;
        draft_fields: unknown;
        draft_created_at: string | null;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const v = rows[0];
  return {
    ok: true,
    data: {
      visit: {
        id: v.id,
        patientId: v.patient_id,
        patientName: v.full_name,
        status: v.status,
        noteTemplateVersionId: v.note_template_version_id,
        processingError: v.processing_error,
        startedAt: v.started_at ? String(v.started_at) : null,
        endedAt: v.ended_at ? String(v.ended_at) : null,
      },
      draft: v.draft_id
        ? {
            id: v.draft_id,
            fields: v.draft_fields,
            createdAt: String(v.draft_created_at),
          }
        : null,
    },
  };
}
