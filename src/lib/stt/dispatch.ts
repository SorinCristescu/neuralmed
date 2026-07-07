import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { inngest } from "@/inngest/client";
import { VISIT_RECORDINGS_BUCKET } from "@/lib/capture/recorder";
import { requestChunkTranscription } from "@/lib/stt/deepgram";
import { storageAdmin } from "@/lib/storage/client";

// STT dispatch seam (TASK-039). The pipeline calls this once per visit and
// then waits for a `transcript.ready` event. TASK-035 fills the real arm:
// Deepgram batch request (language ro, custom vocabulary, EU processing,
// zero retention) whose webhook writes tier2.transcripts and emits the
// event. Until then:
//   * STT_STUB=1 (dev only) emulates the webhook inline — writes a fixture
//     transcript and emits transcript.ready — so the pipeline is exercisable
//     end to end (TASK-039 Verify) before the Deepgram account exists.
//   * otherwise dispatch reports "unconfigured" and the pipeline flags the
//     visit with the manual path (graceful degradation, FR-015).

export type SttDispatch =
  | { ok: true; provider: "deepgram" | "stub" }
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
  DEEPGRAM_API_KEY?: string;
  APP_URL?: string;
  STT_STUB?: string;
  NODE_ENV?: string;
}): "deepgram" | "stub" | "unconfigured" {
  // Deepgram batch needs BOTH the key and a public callback URL — without
  // APP_URL its webhook could never reach us (local dev).
  if (env.DEEPGRAM_API_KEY && env.APP_URL) return "deepgram";
  // The stub must never fabricate clinical text in production.
  if (env.STT_STUB === "1" && env.NODE_ENV !== "production") return "stub";
  return "unconfigured";
}

export async function dispatchTranscription(
  ctx: PracticeContext,
  params: { visitId: string; chunkPaths: string[] },
): Promise<SttDispatch> {
  const mode = sttMode(process.env);

  if (mode === "deepgram") {
    // One async request per self-contained chunk (TASK-035); the webhook
    // accumulates callbacks and emits transcript.ready when all parts land.
    // Chunk ordinals (position in the sorted path list) key the reassembly.
    // Concurrent — a 30-minute consultation is ~30 chunks and this runs
    // inside a pipeline step that Deepgram-side concurrency already caps.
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
        });
      }),
    );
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
    return { ok: true, provider: "deepgram" };
  }

  if (mode === "stub") {
    // Emulate TASK-035's webhook: transcript row, then the ready event.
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
      "Transcrierea nu este configurată (DEEPGRAM_API_KEY absent) — folosiți nota manuală.",
  };
}
