import { NextResponse, type NextRequest } from "next/server";
import { sql } from "drizzle-orm";

import { inngest } from "@/inngest/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import {
  metadataFromPayload,
  transcriptFromPayload,
  verifyWebhookSignature,
} from "@/lib/stt/scribe-batch";

// ElevenLabs Scribe batch callback (replaces the Deepgram callback route).
// One callback per audio chunk; this route accumulates chunk texts into the
// visit's single transcripts row (stt_meta.parts) and, when the last part
// lands, assembles raw_text in chunk order and emits transcript.ready —
// which the TASK-039 pipeline is waiting on (with a DB fallback check, so a
// lost event delays a visit by the wait timeout instead of stranding it).
//
// Auth: ElevenLabs signs the REQUEST BODY (HMAC-SHA256 over
// `<timestamp>.<raw body>`), so unlike the Deepgram arm this replaced, a
// forged transcript cannot be injected at all — and the job identity travels
// inside the signed body as webhook_metadata rather than in query params an
// attacker could edit.
//
// Idempotency is still first-writer-wins per chunk + finalize-once, because
// ElevenLabs may legitimately retry a delivery.
//
// Concurrency: the part merge is a single-statement jsonb update (atomic per
// statement); the finalize UPDATE is guarded by `raw_text = ''`, so exactly
// one concurrent callback wins the right to emit transcript.ready.

export async function POST(request: NextRequest) {
  // Raw body first — the signature is computed over the exact bytes.
  const rawBody = await request.text();
  if (
    !verifyWebhookSignature(rawBody, request.headers.get("elevenlabs-signature"))
  ) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const meta = metadataFromPayload(payload);
  if (!meta) {
    return NextResponse.json({ error: "invalid metadata" }, { status: 400 });
  }
  const {
    visitId,
    practiceId,
    physicianId,
    chunkIndex: chunk,
    totalChunks: of,
  } = meta;

  const text = transcriptFromPayload(payload);
  if (text === null) {
    // ElevenLabs reported an error for this chunk — record it and let the
    // pipeline's wait timeout flag the visit (audio stays preserved).
    console.error(
      `[elevenlabs-stt] callback without transcript for visit ${visitId} chunk ${chunk}`,
    );
    return NextResponse.json({ ok: false }, { status: 202 });
  }

  const ctx: PracticeContext = {
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };

  const chunkKey = String(chunk);
  const finalized = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "transcript.write",
      resourceTable: "tier2.transcripts",
      resourceId: visitId,
    },
    async (tx) => {
      // Merge this part — FIRST WRITER WINS: an already-present part is
      // never overwritten (kills replay mutation), and a row that is
      // already finalized (raw_text <> '', e.g. the dev stub's) is left
      // untouched entirely.
      const rows = (await tx.execute(sql`
        insert into tier2.transcripts
          (visit_id, practice_id, physician_id, raw_text, stt_meta)
        values (${visitId}, ${practiceId}, ${physicianId}, '',
                jsonb_build_object(
                  'provider', 'elevenlabs',
                  'total', ${of}::int,
                  'parts', jsonb_build_object(${chunkKey}::text, ${text}::text)
                ))
        on conflict (visit_id) do update
          set stt_meta = case
            when tier2.transcripts.raw_text <> '' then tier2.transcripts.stt_meta
            else jsonb_set(
              coalesce(tier2.transcripts.stt_meta, '{}'::jsonb),
              '{parts}',
              coalesce(tier2.transcripts.stt_meta->'parts', '{}'::jsonb)
                || case
                     when coalesce(tier2.transcripts.stt_meta->'parts', '{}'::jsonb) ? ${chunkKey}
                     then '{}'::jsonb
                     else jsonb_build_object(${chunkKey}::text, ${text}::text)
                   end
            )
          end
        returning id, raw_text, stt_meta
      `)) as unknown as {
        id: string;
        raw_text: string;
        stt_meta: { total?: number; parts?: Record<string, string> };
      }[];

      const { id, raw_text, stt_meta } = rows[0];
      if (raw_text !== "") return null; // already finalized — nothing to do
      const total = stt_meta.total ?? of;
      const parts = stt_meta.parts ?? {};
      if (Object.keys(parts).length < total) return null;

      // All parts in — assemble in chunk order. The raw_text = '' guard
      // makes exactly one racing callback the finalizer.
      const assembled = Object.keys(parts)
        .map(Number)
        .sort((a, b) => a - b)
        .map((i) => parts[String(i)])
        .filter((part) => part.trim().length > 0)
        .join(" ")
        .trim();
      const won = (await tx.execute(sql`
        update tier2.transcripts
        set raw_text = ${assembled}
        where id = ${id} and raw_text = ''
        returning id
      `)) as unknown as { id: string }[];
      return won.length > 0 ? { transcriptId: id } : null;
    },
  );

  if (finalized) {
    try {
      await inngest.send({
        name: "transcript.ready",
        data: { visitId, practiceId, transcriptId: finalized.transcriptId },
      });
    } catch (err) {
      // The transcript is committed; the pipeline's timeout re-check will
      // find it even though this event is lost. Surface for alerting.
      console.error(
        `[elevenlabs-stt] transcript.ready send failed for visit ${visitId}:`,
        err,
      );
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
