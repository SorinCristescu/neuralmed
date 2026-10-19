import { eq, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { inngest } from "@/inngest/client";
import { CHUNK_SECONDS, VISIT_RECORDINGS_BUCKET } from "@/lib/capture/recorder";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { keytermsForSpecialty } from "@/lib/stt/keyterms-ro";
import { requestChunkTranscription, transcribeOnce } from "@/lib/stt/scribe-batch";
import { storageAdmin } from "@/lib/storage/client";
import { recordVoiceUsage } from "@/lib/voice/usage";

// STT dispatch seam (TASK-039). The pipeline calls this once per visit and
// then waits for a `transcript.ready` event. The real arm is an ElevenLabs
// Scribe batch request (language ro, keyterm biasing, zero retention) whose
// signed webhook writes tier2.transcripts and emits the event. Otherwise:
//   * STT_STUB=1 (dev only) emulates the webhook inline — writes a fixture
//     transcript and emits transcript.ready — so the pipeline is exercisable
//     end to end (TASK-039 Verify) without an ElevenLabs account.
//   * otherwise dispatch reports "unconfigured" and the pipeline flags the
//     visit with the manual path (graceful degradation, FR-015).

export type SttDispatch =
  | { ok: true; provider: "elevenlabs" | "stub" }
  | { ok: false; reason: string };

// Same realistic cardiology consultation as the TASK-038 golden fixture —
// free of PII except the patient name the redaction gate must catch.
const STUB_TRANSCRIPT =
  "Pacientul Ion Popescu, 58 de ani, se prezintă pentru palpitații și " +
  "oboseală la efort de aproximativ două săptămâni. Fumător, cunoscut cu " +
  "hipertensiune și dislipidemie. La examenul clinic: tensiune arterială " +
  "150 cu 95, frecvență cardiacă 88 pe minut, ritm neregulat, sugestiv de " +
  "fibrilație atrială. Fără sufluri semnificative. Concluzie: fibrilație " +
  "atrială nou diagnosticată. Continuăm metoprolol 50 mg de două ori pe zi " +
  "și începem apixaban 5 mg de două ori pe zi pe termen lung. Regim " +
  "hiposodat, renunțare la fumat. Control cu Holter peste o lună.";

export function sttMode(env: {
  ELEVENLABS_API_KEY?: string;
  ELEVENLABS_STT_WEBHOOK_SECRET?: string;
  STT_STUB?: string;
  NODE_ENV?: string;
  DEMO_MODE?: string;
}): "elevenlabs" | "demo-sync" | "stub" | "unconfigured" {
  // Demo deployment: the batch webhook is configured per ElevenLabs
  // WORKSPACE and points at production, so a demo must never use it.
  // Transcribe synchronously instead (docs/plans/cabinet-demo.md §Step 7).
  if (env.DEMO_MODE === "1") return env.ELEVENLABS_API_KEY ? "demo-sync" : "unconfigured";
  // Batch STT needs the key AND the webhook secret: the callback is the only
  // way a transcript comes back, and an unverifiable callback is rejected —
  // so without the secret the pipeline would silently never finish.
  if (env.ELEVENLABS_API_KEY && env.ELEVENLABS_STT_WEBHOOK_SECRET) {
    return "elevenlabs";
  }
  // The stub must never fabricate clinical text in production.
  if (env.STT_STUB === "1" && env.NODE_ENV !== "production") return "stub";
  return "unconfigured";
}

export async function dispatchTranscription(
  ctx: PracticeContext,
  params: { visitId: string; chunkPaths: string[] },
): Promise<SttDispatch> {
  const mode = sttMode(process.env);

  if (mode === "elevenlabs") {
    // Keyterm biasing is specialty-scoped: the curated list exists for
    // cardiology only, and sending it to another specialty would bias the
    // decoder toward terms that will never be said (and bill $0.05/h for it).
    // Unknown/uncurated specialty → undefined → the parameter is omitted.
    const practice = await db1.query.practices.findFirst({
      columns: { specialty: true },
      where: eq(practices.id, ctx.practiceId),
    });
    const keyterms = keytermsForSpecialty(practice?.specialty);

    // One async request per self-contained chunk; the signed webhook
    // accumulates callbacks and emits transcript.ready when all parts land.
    // Chunk ordinals (position in the sorted path list) key the reassembly.
    // Concurrent — a 30-minute consultation is ~30 chunks and this runs
    // inside a pipeline step that provider-side concurrency already caps.
    await Promise.all(
      params.chunkPaths.map(async (path, ordinal) => {
        const { data, error } = await storageAdmin.storage
          .from(VISIT_RECORDINGS_BUCKET)
          .createSignedUrl(path, 3600);
        if (error || !data) {
          throw new Error(`signed url for ${path}: ${error?.message}`); // transient
        }
        await requestChunkTranscription({
          visitId: params.visitId,
          practiceId: ctx.practiceId,
          physicianId: ctx.memberId,
          chunkIndex: ordinal,
          totalChunks: params.chunkPaths.length,
          audioUrl: data.signedUrl,
          keyterms,
        });
      }),
    );
    // Billable minutes, recorded once per visit. Chunks are fixed-length by
    // construction (CHUNK_SECONDS), so the count is the duration — the same
    // derivation recordings.duration_sec uses. Best-effort; never blocks.
    await recordVoiceUsage({
      practiceId: ctx.practiceId,
      kind: "stt_batch",
      model: process.env.ELEVENLABS_STT_BATCH_MODEL ?? "scribe_v2",
      audioSeconds: params.chunkPaths.length * CHUNK_SECONDS,
    });

    await runWithAuditedPracticeContext(
      ctx,
      {
        action: "recording.write",
        resourceTable: "tier2.recordings",
        resourceId: params.visitId,
      },
      (tx) =>
        tx.execute(sql`
          update tier2.recordings
          set status = 'transcribing'
          where visit_id = ${params.visitId}
        `),
    );
    return { ok: true, provider: "elevenlabs" };
  }

  if (mode === "demo-sync") {
    // One synchronous request per chunk, in order; demo consultations are a
    // few minutes long. Then the same transcript row + ready event the
    // webhook would produce.
    const texts: string[] = [];
    for (const path of params.chunkPaths) {
      const { data, error } = await storageAdmin.storage.from(VISIT_RECORDINGS_BUCKET).download(path);
      if (error || !data) throw new Error(`download ${path}: ${error?.message}`); // transient
      const mime = path.endsWith(".webm") ? "audio/webm" : path.endsWith(".ogg") ? "audio/ogg" : "audio/mp4";
      texts.push((await transcribeOnce(Buffer.from(await data.arrayBuffer()), mime)) ?? "");
    }
    await recordVoiceUsage({
      practiceId: ctx.practiceId,
      kind: "stt_batch",
      model: process.env.ELEVENLABS_STT_BATCH_MODEL ?? "scribe_v2",
      audioSeconds: params.chunkPaths.length * CHUNK_SECONDS,
    });
    const raw = texts.join(" ").trim();
    const transcript = await runWithAuditedPracticeContext(
      ctx,
      { action: "transcript.write", resourceTable: "tier2.transcripts", resourceId: params.visitId },
      async (tx) =>
        (await tx.execute(sql`
          insert into tier2.transcripts
            (visit_id, practice_id, physician_id, raw_text, stt_meta)
          values (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId}, ${raw},
                  ${JSON.stringify({ provider: "elevenlabs-sync-demo", chunks: params.chunkPaths.length })}::jsonb)
          on conflict (visit_id) do update
            set raw_text = excluded.raw_text, stt_meta = excluded.stt_meta
          returning id
        `)) as unknown as { id: string }[],
    );
    await inngest.send({
      name: "transcript.ready",
      data: { visitId: params.visitId, practiceId: ctx.practiceId, transcriptId: transcript[0].id },
    });
    return { ok: true, provider: "elevenlabs" };
  }

  if (mode === "stub") {
    // Emulate the batch webhook: transcript row, then the ready event.
    const transcript = await runWithAuditedPracticeContext(
      ctx,
      {
        action: "transcript.write",
        resourceTable: "tier2.transcripts",
        resourceId: params.visitId,
      },
      async (tx) =>
        // Upsert: a replayed dispatch (retry after a later-stage failure)
        // must not trip the one-transcript-per-visit unique from 0012.
        (await tx.execute(sql`
          insert into tier2.transcripts
            (visit_id, practice_id, physician_id, raw_text, stt_meta)
          values (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId},
                  ${STUB_TRANSCRIPT},
                  ${JSON.stringify({ provider: "stub", chunks: params.chunkPaths.length })}::jsonb)
          on conflict (visit_id) do update
            set raw_text = excluded.raw_text, stt_meta = excluded.stt_meta
          returning id
        `)) as unknown as { id: string }[],
    );
    await inngest.send({
      name: "transcript.ready",
      data: {
        visitId: params.visitId,
        practiceId: ctx.practiceId,
        transcriptId: transcript[0].id,
      },
    });
    return { ok: true, provider: "stub" };
  }

  return {
    ok: false,
    reason:
      "Transcrierea nu este configurată (ELEVENLABS_API_KEY absent) — folosiți nota manuală.",
  };
}
