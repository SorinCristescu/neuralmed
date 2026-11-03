import { and, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { readNoteFields } from "@/features/scribe/server/note-fields";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { demoScribeAllowed } from "@/lib/demo/caps";
import { requireTier } from "@/lib/auth/requireTier";
import { storageAdmin } from "@/lib/storage/client";
import { inngest } from "@/inngest/client";
import {
  parseFormSchema,
  type FormSchema,
} from "@/features/forms/schema";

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

export const failure = (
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

// Visit ↔ appointment linkage (TASK-057; deferred from Phase 3): bind the
// capture to the patient's appointment so the pre-visit intake can surface in
// the visit view. Nearest booked/confirmed appointment within ±12h — the
// window absorbs early arrivals and late-running clinics without date-boundary
// timezone games; walk-ins simply have none.
async function resolveAppointmentId(
  practiceId: string,
  patientId: string,
): Promise<string | null> {
  const rows = (await db1.execute(sql`
    select id from tier1.appointments
    where practice_id = ${practiceId}
      and patient_ref = ${patientId}
      -- no_show too: a patient marked absent who turns up late is still seen,
      -- and the consultation completes their appointment.
      and status in ('booked', 'confirmed', 'no_show')
      and starts_at between now() - interval '12 hours'
                        and now() + interval '12 hours'
    order by abs(extract(epoch from (starts_at - now()))) asc
    limit 1
  `)) as unknown as { id: string }[];
  return rows[0]?.id ?? null;
}

// The consultation took place: close the appointment it was started from, so
// the record stops offering "Începe consultația" and the calendar shows it as
// finalized. Called when a recorded visit ends and when a manual note is
// saved. Best-effort — the visit itself is already committed, and a stale
// appointment status must never fail the physician's action.
export async function completeVisitAppointment(
  practiceId: string,
  appointmentId: string | null,
): Promise<void> {
  if (!appointmentId) return;
  await db1
    .update(appointments)
    .set({ status: "completed", updatedAt: new Date() })
    .where(
      and(
        eq(appointments.id, appointmentId),
        eq(appointments.practiceId, practiceId),
        inArray(appointments.status, ["booked", "confirmed", "no_show"]),
      ),
    )
    .catch((err: unknown) =>
      console.error(
        `[capture] could not complete appointment ${appointmentId}:`,
        err instanceof Error ? err.message : err,
      ),
    );
}

export async function startCaptureForContext(
  ctx: PracticeContext,
  params: {
    patientId: string;
    visitTypeId: string;
    /**
     * A Teleconsultație (#255): the visit binds to that appointment, is set
     * «telemedicine», and the consent is the patient's, given in the portal
     * for that appointment (tier2.teleconsult_acceptances.scribe_consent),
     * not the in-office audio_recording one. The caller has checked the
     * appointment is the doctor's and the call is on.
     */
    teleconsultAppointmentId?: string;
  },
): Promise<StartCaptureResult> {
  // The AI scribe is a professional+ feature, and it's off in read-only grace
  // (TASK-065). Gate before any work — the UI hides it, this is the backstop.
  const gate = await requireTier(ctx.practiceId, "professional");
  if (!gate.ok) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message:
          gate.reason === "read_only"
            ? "Abonamentul este în perioada de grație — funcțiile AI sunt oprite. Actualizați metoda de plată pentru a relua."
            : "Scribul AI necesită planul Professional sau superior.",
      },
    };
  }

  // Demo deployment: daily cap on real AI consultations (cost).
  const cap = await demoScribeAllowed(ctx.practiceId);
  if (!cap.ok) return { ok: false, error: { code: "VALIDATION", message: cap.message } };

  const resolved = await resolveNoteTemplateVersion(
    ctx.practiceId,
    params.visitTypeId,
  );
  if ("error" in resolved) return { ok: false, error: resolved.error };

  const teleconsult = params.teleconsultAppointmentId ?? null;
  const appointmentId = teleconsult ?? (await resolveAppointmentId(ctx.practiceId, params.patientId));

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
        // A Teleconsultație: the consent given remotely, for this appointment
        // (Q-B3). The patient may change it only until the doctor lets them
        // in, and the scribe starts only in the call, so no lock is needed
        // (and FOR SHARE would apply the portal-only UPDATE policy).
        const consent = teleconsult
          ? ((await tx.execute(sql`
              select appointment_id as id from tier2.teleconsult_acceptances
              where appointment_id = ${teleconsult} and patient_id = ${params.patientId}
                and scribe_consent
            `)) as unknown as { id: string }[])
          : ((await tx.execute(sql`
              select id from tier2.consents
              where patient_id = ${params.patientId}
                and kind = 'audio_recording' and revoked_at is null
              limit 1
              for share
            `)) as unknown as { id: string }[]);
        if (consent.length === 0) return null;

        const [visit] = (await tx.execute(sql`
          insert into tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id,
             appointment_id, status, started_at, setting)
          values (${ctx.practiceId}, ${ctx.memberId}, ${params.patientId},
                  ${resolved.versionId}, ${appointmentId}, 'in_progress', now(),
                  ${teleconsult ? "telemedicine" : "office"})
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
        teleconsult
          ? "Pacientul nu și-a dat acordul în portal ca asistentul AI să asculte teleconsultația."
          : "Pacientul nu are consimțământ de înregistrare audio — colectați-l din fișa pacientului.",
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
// startManualVisit — "Consultație fără înregistrare". The visit opens with NO
// recording row: nothing is captured, so neither the audio-consent gate nor
// the AI tier applies — documenting a consultation by hand is basic charting.
// A visit that is in_progress without a recording row is a manual one; the
// surface renders the manual note form for it instead of the capture view.
// ---------------------------------------------------------------------------

export async function startManualVisitForContext(
  ctx: PracticeContext,
  params: { patientId: string; visitTypeId: string },
): Promise<{ ok: true; visitId: string } | { ok: false; error: CaptureFailure }> {
  const resolved = await resolveNoteTemplateVersion(
    ctx.practiceId,
    params.visitTypeId,
  );
  if ("error" in resolved) return { ok: false, error: resolved.error };

  const appointmentId = await resolveAppointmentId(
    ctx.practiceId,
    params.patientId,
  );

  try {
    const [visit] = await runWithAuditedPracticeContext(
      ctx,
      {
        action: "visit.write",
        patientId: params.patientId,
        resourceTable: "tier2.visits",
      },
      async (tx) =>
        (await tx.execute(sql`
          insert into tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id,
             appointment_id, status, started_at)
          values (${ctx.practiceId}, ${ctx.memberId}, ${params.patientId},
                  ${resolved.versionId}, ${appointmentId}, 'in_progress', now())
          returning id
        `)) as unknown as { id: string }[],
    );
    return { ok: true, visitId: visit.id };
  } catch (err) {
    for (let e: unknown = err; e instanceof Error; e = e.cause) {
      if (e.message.includes("row-level security")) {
        return failure("GONE", "Pacientul nu există sau nu este legat de cabinet.");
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
        select v.id from tier2.visits v
        where v.id = ${params.visitId}
          and v.physician_id = ${ctx.memberId}
          and v.status = 'in_progress'
          -- A manual visit has no recording row: no audio may land on it,
          -- including from a stale capture tab after switchToManual.
          and exists (select 1 from tier2.recordings r where r.visit_id = v.id)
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
        returning id, appointment_id
      `)) as unknown as { id: string; appointment_id: string | null }[],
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
        // Constant nonce: double "end visit" clicks still dedupe; only the
        // TASK-076 retry path mints fresh nonces.
        dispatchNonce: "initial",
      },
    });
  } catch (err) {
    // Roll the transition back so the physician can retry immediately —
    // the stuck-visit sweep (TASK-076) would otherwise only catch this
    // stranded 'ended' visit on its next 15-minute pass.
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

  await completeVisitAppointment(ctx.practiceId, updated[0].appointment_id);

  return { ok: true };
}

// ---------------------------------------------------------------------------
// abortVisit — discard a capture entirely (0077). The visit closes as
// 'aborted' (never 'ended', so visit.ended — and with it transcription — is
// never emitted), the recording row goes, and every uploaded chunk is deleted
// from storage. The visit row itself stays: no DELETE policy on visits, and
// an abandoned capture is still part of the audit trail.
//
// Order matters: the status flips FIRST, inside the transaction, because
// createChunkUploadUrlForContext only signs uploads for 'in_progress' visits —
// once aborted, no new chunk can be authorised. The client also stops the
// recorder and drains its in-flight uploads before calling, so the storage
// sweep afterwards sees everything that was going to land.
// ---------------------------------------------------------------------------

export async function abortVisitForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<{ ok: true; deletedChunks: number } | { ok: false; error: CaptureFailure }> {
  const aborted = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "visit.write",
      resourceTable: "tier2.visits",
      resourceId: params.visitId,
    },
    async (tx) => {
      const rows = (await tx.execute(sql`
        update tier2.visits
        set status = 'aborted', ended_at = now(), updated_at = now()
        where id = ${params.visitId}
          and physician_id = ${ctx.memberId}
          and status = 'in_progress'
        returning id
      `)) as unknown as { id: string }[];
      if (rows.length === 0) return false;
      await tx.execute(sql`
        delete from tier2.recordings where visit_id = ${params.visitId}
      `);
      return true;
    },
  );
  if (!aborted) {
    return failure(
      "GONE",
      "Consultația nu mai este în desfășurare — nu mai poate fi anulată.",
    );
  }

  const purged = await purgeVisitAudio(ctx.practiceId, params.visitId);
  if ("error" in purged) return failure("CONFLICT", purged.error);
  return { ok: true, deletedChunks: purged.deletedChunks };
}

// Deletes every uploaded chunk of a visit from storage. Callers have already
// removed the recording row in a committed transaction, so no new chunk can
// be signed for upload (createChunkUploadUrlForContext needs that row).
export async function purgeVisitAudio(
  practiceId: string,
  visitId: string,
): Promise<{ deletedChunks: number } | { error: string }> {
  await ensureBucket();
  const prefix = `${practiceId}/${visitId}`;
  const { data, error } = await storageAdmin.storage
    .from(VISIT_RECORDINGS_BUCKET)
    .list(prefix, { limit: 1000 });
  if (error) return { error: error.message };
  const paths = (data ?? []).map((f) => `${prefix}/${f.name}`);
  if (paths.length > 0) {
    const { error: removeError } = await storageAdmin.storage
      .from(VISIT_RECORDINGS_BUCKET)
      .remove(paths);
    if (removeError) return { error: removeError.message };
  }
  return { deletedChunks: paths.length };
}

// ---------------------------------------------------------------------------
// switchToManual — "Consultație fără înregistrare" from the capture screen.
// Like abort, everything recorded is deleted and nothing is transcribed; but
// the visit stays OPEN (in_progress, now without a recording row), so the
// physician documents this same consultation by hand.
// ---------------------------------------------------------------------------

export async function switchToManualForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<{ ok: true; deletedChunks: number } | { ok: false; error: CaptureFailure }> {
  const switched = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "visit.write",
      resourceTable: "tier2.visits",
      resourceId: params.visitId,
    },
    async (tx) => {
      const rows = (await tx.execute(sql`
        select id from tier2.visits
        where id = ${params.visitId}
          and physician_id = ${ctx.memberId}
          and status = 'in_progress'
        for update
      `)) as unknown as { id: string }[];
      if (rows.length === 0) return false;
      await tx.execute(sql`
        delete from tier2.recordings where visit_id = ${params.visitId}
      `);
      return true;
    },
  );
  if (!switched) {
    return failure(
      "GONE",
      "Consultația nu mai este în desfășurare — nu poate trece la nota manuală.",
    );
  }
  const purged = await purgeVisitAudio(ctx.practiceId, params.visitId);
  if ("error" in purged) return failure("CONFLICT", purged.error);
  return { ok: true, deletedChunks: purged.deletedChunks };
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
    /** False for a manual visit ("Consultație fără înregistrare"). */
    hasRecording: boolean;
  };
  draft: {
    id: string;
    fields: unknown;
    createdAt: string;
  } | null;
  // TASK-057: the appointment's submitted pre-visit questionnaires, each with
  // the schema version it was answered against. Empty for walk-ins or when
  // nothing was submitted. Consents live in the same table and are left out.
  intakes: PreVisitIntake[];
};

export type PreVisitIntake = {
  title: string;
  submittedAt: string;
  schema: FormSchema;
  values: Record<string, unknown>;
  /** Clinical labels for the controlled-list codes among the answers. */
  codeLabels: Record<string, string>;
};

// The standard questionnaire every cabinet gets; a cabinet's own (specialty)
// questionnaire reads first, the standard one after it.
const STANDARD_INTAKE_KEY = "intake_generic";

// Catalogue-bound answers (allergies, record-bound history lists) are stored
// as terminology codes; the physician reads them by their clinical label.
async function intakeCodeLabels(
  answers: Record<string, unknown>[],
): Promise<Record<string, string>> {
  const codes = [
    ...new Set(
      answers
        .flatMap((values) => Object.values(values))
        .flatMap((v) => (Array.isArray(v) ? v : []))
        .filter((c): c is string => typeof c === "string" && !c.startsWith("free:")),
    ),
  ];
  if (codes.length === 0) return {};
  const rows = (await db1.execute(sql`
    select code, label_clinical from tier1.terminology_item
    where code in (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
  `)) as unknown as { code: string; label_clinical: string }[];
  return Object.fromEntries(rows.map((r) => [r.code, r.label_clinical]));
}

export async function intakesFor(
  practiceId: string,
  responses: {
    responses: Record<string, unknown>;
    template_version_id: string;
    submitted_at: string | Date;
  }[],
): Promise<PreVisitIntake[]> {
  if (responses.length === 0) return [];
  const versions = await db1
    .select({
      id: formTemplateVersions.id,
      schema: formTemplateVersions.schema,
      name: formTemplates.name,
      starterKey: formTemplates.sourceStarterKey,
    })
    .from(formTemplateVersions)
    .innerJoin(formTemplates, eq(formTemplates.id, formTemplateVersions.templateId))
    .where(
      and(
        inArray(
          formTemplateVersions.id,
          responses.map((r) => r.template_version_id),
        ),
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.kind, "previsit_intake"),
      ),
    );
  const byId = new Map(versions.map((ver) => [ver.id, ver]));

  const found = responses.flatMap((r) => {
    const ver = byId.get(r.template_version_id);
    const parsed = ver ? parseFormSchema(ver.schema) : null;
    if (!ver || !parsed?.success) return [];
    return [{ ver, schema: parsed.data, r }];
  });
  if (found.length === 0) return [];

  const codeLabels = await intakeCodeLabels(found.map((f) => f.r.responses));
  return found
    .sort(
      (a, b) =>
        Number(a.ver.starterKey === STANDARD_INTAKE_KEY) -
        Number(b.ver.starterKey === STANDARD_INTAKE_KEY),
    )
    .map(({ ver, schema, r }) => ({
      title: ver.name,
      submittedAt: new Date(r.submitted_at).toISOString(),
      schema,
      values: r.responses,
      codeLabels,
    }));
}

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
    async (tx) => {
      const base = (await tx.execute(sql`
        select v.id, v.patient_id, p.full_name, v.status,
               v.note_template_version_id, v.processing_error,
               v.started_at, v.ended_at,
               exists (
                 select 1 from tier2.recordings r where r.visit_id = v.id
               ) as has_recording,
               d.id as draft_id,
               d.created_at as draft_created_at,
               v.appointment_id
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
        has_recording: boolean;
        draft_id: string | null;
        draft_fields: unknown;
        draft_created_at: string | null;
        appointment_id: string | null;
      }[];
      if (base.length === 0) return [];
      // W4-c/d: field values come from tier2.visit_note_field.
      const draft_fields = base[0].draft_id
        ? await readNoteFields(tx, params.visitId)
        : null;
      // Every form answered for this appointment: questionnaires and consents
      // share the table; the kind is tier1 and filtered below.
      const responses = base[0].appointment_id
        ? ((await tx.execute(sql`
            select responses, template_version_id, submitted_at
            from tier2.intake_responses
            where appointment_ref = ${base[0].appointment_id}
              and practice_id = ${ctx.practiceId}
            order by submitted_at
          `)) as unknown as {
            responses: Record<string, unknown>;
            template_version_id: string;
            submitted_at: string | Date;
          }[])
        : [];
      return [{ ...base[0], draft_fields, responses }];
    },
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const v = rows[0];

  // The schemas are tier1 (non-PHI), resolved by the version each answer was
  // given against, practice-scoped as defense in depth (a foreign version id
  // yields no schema, never another practice's form). Only questionnaires:
  // a signed consent is not something the physician reads before the visit.
  const intakes = await intakesFor(ctx.practiceId, v.responses);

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
        hasRecording: v.has_recording,
      },
      draft: v.draft_id
        ? {
            id: v.draft_id,
            fields: v.draft_fields,
            createdAt: String(v.draft_created_at),
          }
        : null,
      intakes,
    },
  };
}
