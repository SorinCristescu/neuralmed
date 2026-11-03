import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { inngest } from "@/inngest/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplateVersions } from "@/lib/db/tier1/schema";
import { parseFormSchema } from "@/features/forms/schema";
import {
  emptyExtraction,
  extractNoteFields,
} from "@/lib/ai/extraction/extract";
import { redactionGate } from "@/lib/ai/redaction/gate";
import { trackServer } from "@/lib/analytics-server";
import { reportOps } from "@/lib/observability/alerts";
import { dispatchTranscription } from "@/lib/stt/dispatch";
import { CHUNK_SECONDS, VISIT_RECORDINGS_BUCKET } from "@/lib/capture/recorder";
import { storageAdmin } from "@/lib/storage/client";
import { writeNoteFields } from "@/features/scribe/server/note-fields";
import { readVisitPicks } from "@/features/scribe/server/visit-picks";
import { applyPicks } from "@/features/scribe/medication-picks";
import { purgeVisitAudio } from "@/features/scribe/server/capture";

// visit.ended → assemble chunks → STT (transcript.ready) → redaction gate →
// extraction → note_drafts row → draft.ready event (TASK-039, PRD § API —
// Inngest functions, § Edge Cases — Scribe pipeline).
//
// PHI DISCIPLINE (src/inngest/client.ts): Inngest stores event payloads AND
// step return values outside tier2 — so steps here return IDs and flags
// ONLY. That is why redact→extract→save-draft is a single step: the
// clinical content (transcript text, extracted values) lives its entire
// life inside one step execution and lands directly in tier2.
//
// Context: the event carries IDs only; the PHI context is reconstructed as
// the treating physician (actor audited as "system") — tier2 RLS policies
// on visits/transcripts/note_drafts are physician-scoped.
//
// Failure discipline (mirrors draft-form-from-upload): PERMANENT failures
// (no audio chunks, STT unconfigured, transcript never arrived, unusable
// audio) flow to flagVisit — the visit keeps status 'processing' with
// processing_error set, audio preserved, manual path surfaced in the UI.
// Transient errors throw and spend Inngest retries; exhausted retries hit
// onFailure, which flags the visit the same way.
//
// The "stuck > 30 min" sweep from the PRD edge table is the per-visit
// waitForEvent timeout (+ a DB re-check, so a LOST transcript.ready event
// cannot strand a visit whose transcript actually landed) plus onFailure
// for crashed runs.

const TRANSCRIPT_TIMEOUT = "30m";
// Function retries and the degrade-on-last-attempt guard must agree:
// Inngest's `attempt` is zero-indexed and maxes out at `retries`.
const RETRIES = 3;

function pipelineContext(data: {
  practiceId: string;
  physicianId: string;
}): PracticeContext {
  return {
    practiceId: data.practiceId,
    memberId: data.physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
}

async function flagVisit(
  ctx: PracticeContext,
  visitId: string,
  reason: string,
): Promise<void> {
  await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.write", resourceTable: "tier2.visits", resourceId: visitId },
    (tx) =>
      tx.execute(sql`
        update tier2.visits
        set processing_error = ${reason}
        where id = ${visitId}
      `),
  );
}

// The visit's finalized transcript, if any (raw_text = '' means the webhook
// is still accumulating chunk parts). IDs only — the text stays in tier2.
async function findFinalizedTranscript(
  ctx: PracticeContext,
  visitId: string,
): Promise<{ transcriptId: string } | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "transcript.read",
      resourceTable: "tier2.transcripts",
      resourceId: visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id from tier2.transcripts
        where visit_id = ${visitId} and raw_text <> ''
        limit 1
      `)) as unknown as { id: string }[],
  );
  return rows.length > 0 ? { transcriptId: rows[0].id } : null;
}

export const processVisitRecording = inngest.createFunction(
  {
    id: "process-visit-recording",
    retries: RETRIES,
    // Provider batch concurrency cap (PRD § Edge Cases / task notes). 5 is
    // the Inngest free-plan ceiling — a higher value fails the app sync.
    // Runs parked in step.waitForEvent (awaiting the STT webhook) don't
    // count against it, so this only bounds steps actually executing.
    concurrency: [{ limit: 5 }],
    // A visit is processed once PER DISPATCH: replayed visit.ended events
    // attach to the same run instead of racing a duplicate pipeline, while a
    // physician retry (TASK-076) carries a fresh nonce so it is NOT deduped
    // against the failed original (Inngest idempotency windows last 24h).
    idempotency: 'event.data.visitId + ":" + event.data.dispatchNonce',
    triggers: [{ event: "visit.ended" }],
    onFailure: async ({ event, error }) => {
      const data = event.data.event.data as {
        visitId: string;
        practiceId: string;
        physicianId: string;
      };
      // Raw error text stays in logs — physicians get a plain message, not
      // provider HTTP bodies.
      console.error(
        `[pipeline] visit ${data.visitId} failed permanently:`,
        error,
      );
      // Alerting signal (TASK-082): Sentry rule keys on tags.ops.
      reportOps("scribe_pipeline_failure", { visitId: data.visitId });
      await flagVisit(
        pipelineContext(data),
        data.visitId,
        "Procesarea a eșuat neașteptat. Înregistrarea audio este păstrată — folosiți nota manuală.",
      );
    },
  },
  async ({ event, step, attempt }) => {
    const data = event.data as {
      visitId: string;
      practiceId: string;
      physicianId: string;
    };
    const { visitId } = data;
    const ctx = pipelineContext(data);

    async function fail(reason: string) {
      await step.run("flag-visit", () => flagVisit(ctx, visitId, reason));
      return { ok: false as const, visitId, reason };
    }

    // 1. Claim the visit and assemble the chunk manifest. 'ended' →
    // 'processing' transitions exactly once; a replay finds 'processing'
    // and continues, any other status means there is nothing to do.
    const assembled = await step.run("assemble-chunks", async () => {
      const claimed = await runWithAuditedPracticeContext(
        ctx,
        {
          action: "visit.write",
          resourceTable: "tier2.visits",
          resourceId: visitId,
        },
        async (tx) =>
          (await tx.execute(sql`
            update tier2.visits
            set status = 'processing', processing_error = null
            where id = ${visitId} and status in ('ended', 'processing')
            returning id, note_template_version_id
          `)) as unknown as { id: string; note_template_version_id: string }[],
      );
      if (claimed.length === 0) {
        return { skip: "vizita nu mai este în procesare" as string };
      }

      const { data: files, error } = await storageAdmin.storage
        .from(VISIT_RECORDINGS_BUCKET)
        .list(`${ctx.practiceId}/${visitId}`, { limit: 1000 });
      if (error) throw new Error(`storage list: ${error.message}`); // transient

      const chunkPaths = (files ?? [])
        .filter((f) => /^chunk-\d{3}\./.test(f.name))
        .map((f) => `${ctx.practiceId}/${visitId}/${f.name}`)
        .sort();

      await runWithAuditedPracticeContext(
        ctx,
        {
          action: "recording.write",
          resourceTable: "tier2.recordings",
          resourceId: visitId,
        },
        (tx) =>
          tx.execute(sql`
            update tier2.recordings
            set status = ${chunkPaths.length > 0 ? "uploaded" : "failed"},
                duration_sec = ${chunkPaths.length * CHUNK_SECONDS}
            where visit_id = ${visitId}
          `),
      );

      return {
        skip: null as string | null,
        noteTemplateVersionId: claimed[0].note_template_version_id,
        chunkPaths,
      };
    });
    if (assembled.skip) return { ok: true as const, visitId, skipped: assembled.skip };
    if (!("chunkPaths" in assembled) || assembled.chunkPaths.length === 0) {
      // Mic muted / nothing uploaded (PRD edge: empty audio) — manual path.
      return fail(
        "Nicio secvență audio pe server — înregistrare goală sau neîncărcată. Folosiți nota manuală.",
      );
    }

    // 2. Get a finalized transcript. Idempotent re-runs (or a lost
    // transcript.ready event) find the existing row instead of
    // re-dispatching or waiting for an event that already fired:
    //   a. transcript already in tier2 → use it;
    //   b. otherwise dispatch STT and re-check (the dev stub — and a very
    //      fast STT callback — finalize BEFORE waitForEvent would
    //      register, and Inngest only matches events after registration);
    //   c. otherwise wait for transcript.ready (30 min = the stuck sweep);
    //   d. on timeout, one last DB check catches a webhook whose event
    //      send failed after committing the transcript.
    let transcript = await step.run("check-transcript", () =>
      findFinalizedTranscript(ctx, visitId),
    );
    if (!transcript) {
      const dispatched = await step.run("dispatch-stt", () =>
        dispatchTranscription(ctx, {
          visitId,
          chunkPaths: assembled.chunkPaths,
        }),
      );
      if (!dispatched.ok) return fail(dispatched.reason);

      transcript = await step.run("check-transcript-after-dispatch", () =>
        findFinalizedTranscript(ctx, visitId),
      );
    }
    if (!transcript) {
      const ready = await step.waitForEvent("wait-transcript-ready", {
        event: "transcript.ready",
        timeout: TRANSCRIPT_TIMEOUT,
        if: `async.data.visitId == "${visitId}"`,
      });
      transcript = ready
        ? { transcriptId: ready.data.transcriptId as string }
        : await step.run("recheck-transcript", () =>
            findFinalizedTranscript(ctx, visitId),
          );
    }
    if (!transcript) {
      return fail(
        "Transcrierea nu s-a încheiat în 30 de minute — furnizorul STT pare indisponibil. Audio este păstrat; folosiți nota manuală.",
      );
    }

    // 3. Redact → extract → save the draft, in ONE step. Two reasons this
    // cannot be split: the gate's branded transcript must not cross a
    // serialization boundary (the brand is an unexported symbol), and step
    // return values are memoized OUTSIDE tier2 by Inngest — so the clinical
    // content is written to tier2 here and only IDs/flags are returned.
    const saved = await step.run("redact-extract-save", async () => {
      const rows = await runWithAuditedPracticeContext(
        ctx,
        {
          action: "transcript.read",
          resourceTable: "tier2.transcripts",
          resourceId: transcript.transcriptId,
        },
        async (tx) =>
          (await tx.execute(sql`
            select id, raw_text from tier2.transcripts
            where id = ${transcript.transcriptId}
          `)) as unknown as { id: string; raw_text: string }[],
      );
      if (rows.length === 0) {
        throw new Error("transcriptul semnalat nu există în tier2");
      }
      if (!rows[0].raw_text.trim()) {
        // Mic muted / unusable audio (PRD edge) — permanent, not retryable.
        return { unusable: true as const };
      }

      // Fail closed: spaCy down → throw → retries → onFailure. No LLM ever
      // sees unredacted tier2 text.
      const redacted = await redactionGate({
        rawText: rows[0].raw_text,
        practiceId: ctx.practiceId,
      });
      await runWithAuditedPracticeContext(
        ctx,
        {
          action: "transcript.write",
          resourceTable: "tier2.transcripts",
          resourceId: transcript.transcriptId,
        },
        (tx) =>
          tx.execute(sql`
            update tier2.transcripts
            set redacted_text = ${redacted.redactedText},
                redaction_map = ${JSON.stringify(redacted.map)}::jsonb
            where id = ${transcript.transcriptId}
          `),
      );

      const versionRow = await db1.query.formTemplateVersions.findFirst({
        where: eq(formTemplateVersions.id, assembled.noteTemplateVersionId),
      });
      const parsed = versionRow ? parseFormSchema(versionRow.schema) : null;
      if (!parsed?.success) {
        throw new Error(
          `schema formularului (versiunea ${assembled.noteTemplateVersionId}) nu a putut fi încărcată`,
        );
      }
      const schema = parsed.data;

      let fields;
      let degraded = false;
      try {
        fields = await extractNoteFields({
          schema,
          transcript: redacted,
          practiceId: ctx.practiceId,
        });
      } catch (err) {
        // Retries happen at the function level; on the LAST attempt fall
        // back to the contract draft: all fields "not found", transcript
        // visible, manual completion (PRD edge table).
        if (attempt < RETRIES) throw err;
        fields = emptyExtraction(schema);
        degraded = true;
      }

      // Draft + terminal statuses in one transaction; the upsert keyed on
      // visit_id makes replays land on the same row.
      const draftRows = await runWithAuditedPracticeContext(
        ctx,
        {
          action: "note_draft.write",
          resourceTable: "tier2.note_drafts",
          resourceId: visitId,
        },
        async (tx) => {
          // The anchor row: id, transcript link, and the lock that serializes
          // review against confirmation. Field VALUES live in
          // tier2.visit_note_field (W4-c) — `fields` is written as an empty
          // object and is dropped in W4-d.
          const inserted = (await tx.execute(sql`
            insert into tier2.note_drafts
              (visit_id, practice_id, physician_id, transcript_id)
            values (${visitId}, ${ctx.practiceId}, ${ctx.memberId},
                    ${transcript.transcriptId})
            on conflict (visit_id) do update
              set transcript_id = excluded.transcript_id
            returning id
          `)) as unknown as { id: string }[];
          // ⚠️ Guarded on status='pending' inside writeNoteFields: a pipeline
          // replay must never overwrite review a physician has already done
          // (tests/isolation/note-field-rows.test.ts).
          // Medicines the physician picked while recording (7.13 b, #179)
          // join the extraction once each. Read here, in the save
          // transaction: picks close when the recording ends, so none can
          // arrive after this read.
          const picks = await readVisitPicks(tx, visitId);
          await writeNoteFields(tx, {
            visitId,
            practiceId: ctx.practiceId,
            physicianId: ctx.memberId!,
            schema,
            fields: applyPicks(schema, fields, picks),
          });
          await tx.execute(sql`
            update tier2.visits
            set status = 'draft_ready',
                draft_ready_at = now(),
                processing_error = ${
                  degraded
                    ? "Extragerea AI a eșuat — schița are toate câmpurile goale; completați manual din transcriere."
                    : null
                }
            where id = ${visitId} and status = 'processing'
          `);
          await tx.execute(sql`
            update tier2.recordings
            set status = 'transcribed'
            where visit_id = ${visitId}
          `);
          return inserted;
        },
      );

      return { draftId: draftRows[0].id, degraded };
    });

    if ("unusable" in saved) {
      return fail(
        "Transcrierea este goală — audio inutilizabil (microfon oprit?). Ascultați înregistrarea și folosiți nota manuală.",
      );
    }

    // A Teleconsultație's audio is not kept (#255, plan T6): the note
    // stands on the transcript, and the chunks go once the draft is saved.
    // (In-office recordings stay for playback and recovery.)
    await step.run("purge-teleconsult-audio", async () => {
      const [visit] = await runWithAuditedPracticeContext(
        ctx,
        { action: "visit.read", resourceTable: "tier2.visits" },
        async (tx) => (await tx.execute(sql`select setting from tier2.visits where id = ${visitId}`)) as unknown as { setting: string }[],
      );
      if (visit?.setting !== "telemedicine") return { purged: false };
      const result = await purgeVisitAudio(ctx.practiceId, visitId);
      if ("error" in result) throw new Error(`teleconsult audio purge failed: ${result.error}`);
      return { purged: true, chunks: result.deletedChunks };
    });

    // 4. Notification seam (FR-030 minimal): IDs only; the dashboard queue
    // reads visits.status, the bell (TASK-043) will consume this event.
    await step.sendEvent("emit-draft-ready", {
      name: "draft.ready",
      data: {
        visitId,
        practiceId: ctx.practiceId,
        physicianId: ctx.memberId,
      },
    });

    // Funnel event (TASK-081): queue health — visit-close → draft-ready.
    await step.run("track-draft-ready", () =>
      trackServer("draft_ready", {
        practiceId: ctx.practiceId,
        degraded: saved.degraded,
      }),
    );

    return { ok: true as const, visitId, degraded: saved.degraded };
  },
);
