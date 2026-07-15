import { NextResponse, type NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { inngest } from "@/inngest/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import {
  transcriptFromCallback,
  verifyCallbackSignature,
} from "@/lib/stt/deepgram";

// Deepgram batch callback (TASK-035). One callback per audio chunk; this
// route accumulates chunk texts into the visit's single transcripts row
// (stt_meta.parts) and, when the last part lands, assembles raw_text in
// chunk order and emits transcript.ready — which the TASK-039 pipeline is
// waiting on (with a DB fallback check, so a lost event delays a visit by
// the wait timeout instead of stranding it).
//
// Auth: the callback URL carries an expiring HMAC (keyed with the Deepgram
// API key) over the job identity — recomputed here before anything touches
// tier2. The body cannot be pre-signed, so writes are FIRST-WRITER-WINS per
// chunk and finalize-once: after the legitimate callbacks land, replays and
// forgeries change nothing.
//
// Concurrency: the part merge is a single-statement jsonb update (atomic
// per statement); the finalize UPDATE is guarded by `raw_text = ''`, so
// exactly one concurrent callback wins the right to emit transcript.ready.

const paramsSchema = z.object({
  visitId: z.uuid(),
  practiceId: z.uuid(),
  physicianId: z.uuid(),
  chunk: z.coerce.number().int().min(0).max(999),
  of: z.coerce.number().int().min(1).max(1000),
  exp: z.coerce.number().int(),
  sig: z.string().regex(/^[0-9a-f]{64}$/),
});

export async function POST(request: NextRequest) {
  const raw = Object.fromEntries(request.nextUrl.searchParams);
  const parsed = paramsSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid params" }, { status: 400 });
  }
  const { visitId, practiceId, physicianId, chunk, of, exp, sig } = parsed.data;

  if (
    !verifyCallbackSignature(
      {
        visitId,
        practiceId,
        physicianId,
        chunkIndex: chunk,
        totalChunks: of,
        expiresAt: exp,
      },
      sig,
    )
  ) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  const payload = (await request.json().catch(() => null)) as unknown;
  const text = transcriptFromCallback(payload);
  if (text === null) {
    // Deepgram reported an error for this chunk — record it and let the
    // pipeline's wait timeout flag the visit (audio stays preserved).
    console.error(
      `[deepgram] callback without transcript for visit ${visitId} chunk ${chunk}`,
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
                  'provider', 'deepgram',
                  'total', ${of},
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
        `[deepgram] transcript.ready send failed for visit ${visitId}:`,
        err,
      );
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
