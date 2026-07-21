import "server-only";

import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import { inngest } from "@/inngest/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { VISIT_RECORDINGS_BUCKET } from "@/lib/capture/recorder";
import { storageAdmin } from "@/lib/storage/client";

import { failure, type CaptureFailure } from "@/features/scribe/server/capture";

// Pipeline recovery (TASK-076, PRD § Edge Cases — Scribe pipeline): the
// physician-facing half of the stuck/failed-visit story. The sweep
// (src/inngest/sweep-stuck-visits.ts) flags visits the pipeline lost; this
// module lets the owning physician retry processing once the vendor
// recovers, and listen to the preserved audio when the transcript came back
// unusable ("garbage audio" row — playback is how they decide between
// retrying and going manual).

export type SendEvent = (event: {
  name: string;
  data: Record<string, string>;
}) => Promise<unknown>;

// ---------------------------------------------------------------------------
// retryProcessing — re-arm a flagged visit and re-emit visit.ended.
//
// Only FLAGGED visits are retryable (processing_error set): a healthy
// in-flight pipeline must not be re-kicked into a racing duplicate run. The
// pipeline's idempotency key includes the dispatch nonce, so the retry event
// starts a fresh run instead of deduping against the original.
// ---------------------------------------------------------------------------

export async function retryProcessingForContext(
  ctx: PracticeContext,
  params: { visitId: string },
  sendEvent: SendEvent = (event) => inngest.send(event),
): Promise<{ ok: true } | { ok: false; error: CaptureFailure }> {
  const rearmed = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "visit.write",
      resourceTable: "tier2.visits",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.visits
        set status = 'ended', processing_error = null
        where id = ${params.visitId}
          and physician_id = ${ctx.memberId}
          and status in ('ended', 'processing')
          and processing_error is not null
        returning id
      `)) as unknown as { id: string }[],
  );
  if (rearmed.length === 0) {
    return failure(
      "GONE",
      "Vizita nu există, nu vă aparține sau nu are o procesare eșuată de reîncercat.",
    );
  }

  try {
    await sendEvent({
      name: "visit.ended",
      data: {
        visitId: params.visitId,
        practiceId: ctx.practiceId,
        physicianId: ctx.memberId,
        dispatchNonce: randomUUID(),
      },
    });
  } catch (err) {
    // Restore the flag so the visit doesn't look healthy with no pipeline
    // run behind it — the physician can retry again or go manual.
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
          set processing_error = 'Reîncercarea nu a pornit — încercați din nou sau documentați manual.'
          where id = ${params.visitId} and status = 'ended'
        `),
    );
    console.error(
      `[scribe] retry emit failed for visit ${params.visitId}:`,
      err instanceof Error ? err.message : err,
    );
    return failure(
      "CONFLICT",
      "Reîncercarea nu a pornit — încercați din nou sau documentați manual.",
    );
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// getPlayback — short-TTL signed URLs for the visit's preserved audio chunks
// (owning physician only; the bucket stays private per NFR Security).
// ---------------------------------------------------------------------------

const PLAYBACK_TTL_SECONDS = 600;

export async function getPlaybackForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<
  | { ok: true; chunks: { index: number; url: string }[] }
  | { ok: false; error: CaptureFailure }
> {
  // Audited ownership check first — the signed URLs bypass RLS, so nothing
  // is listed or signed until the physician-scoped read succeeds.
  const owned = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "recording.read",
      resourceTable: "tier2.recordings",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select v.id from tier2.visits v
        where v.id = ${params.visitId} and v.physician_id = ${ctx.memberId}
      `)) as unknown as { id: string }[],
  );
  if (owned.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }

  const prefix = `${ctx.practiceId}/${params.visitId}`;
  const { data: files, error } = await storageAdmin.storage
    .from(VISIT_RECORDINGS_BUCKET)
    .list(prefix, { limit: 1000 });
  if (error) {
    return failure("CONFLICT", "Înregistrarea nu s-a putut lista — reîncercați.");
  }

  const chunkNames = (files ?? [])
    .map((f) => f.name)
    .filter((name) => /^chunk-\d{3}\./.test(name))
    .sort();
  if (chunkNames.length === 0) {
    return failure(
      "GONE",
      "Nu există secvențe audio pe server pentru această vizită.",
    );
  }

  const chunks: { index: number; url: string }[] = [];
  for (const name of chunkNames) {
    const { data, error: signError } = await storageAdmin.storage
      .from(VISIT_RECORDINGS_BUCKET)
      .createSignedUrl(`${prefix}/${name}`, PLAYBACK_TTL_SECONDS);
    if (signError || !data) {
      return failure(
        "CONFLICT",
        "Legăturile de redare nu s-au putut genera — reîncercați.",
      );
    }
    chunks.push({ index: Number(name.slice(6, 9)), url: data.signedUrl });
  }

  return { ok: true, chunks };
}
