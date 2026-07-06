"use server";

import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";
import { storageAdmin } from "@/lib/storage/client";

// PWA audio-capture interruption test (TASK-030, PRD § Open Questions Q3).
// Dev-only harness: signed chunk uploads into a private `capture-test`
// bucket, prefixed per user+session so a reload/interruption can verify
// exactly which chunks survived server-side. Callers must be signed-in
// practice members; in production the harness must be explicitly enabled.

const CAPTURE_TEST_BUCKET = "capture-test";

const paramsSchema = z.object({
  sessionId: z.uuid(),
  chunkIndex: z.number().int().min(0).max(999),
  mimeType: z.enum(["audio/webm", "audio/mp4", "audio/ogg"]),
});

const EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

async function requireTester() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.CAPTURE_TEST_ENABLED !== "1"
  ) {
    return null;
  }
  try {
    // memberId (tier1 UUID) doubles as the storage path prefix — chunks are
    // scoped per practice member, and listing another member's session is
    // impossible by construction.
    const ctx = await getPracticeContext();
    return ctx.memberId;
  } catch {
    return null;
  }
}

let bucketReady = false;

async function ensureBucket() {
  if (bucketReady) return;
  const { error } = await storageAdmin.storage.createBucket(
    CAPTURE_TEST_BUCKET,
    {
      public: false,
      fileSizeLimit: "25MB",
      allowedMimeTypes: ["audio/webm", "audio/mp4", "audio/ogg"],
    },
  );
  // "already exists" is the steady state after the first call ever.
  if (error && !/already exists/i.test(error.message)) {
    throw new Error(`capture-test bucket: ${error.message}`);
  }
  bucketReady = true;
}

export async function createChunkUploadUrl(params: {
  sessionId: string;
  chunkIndex: number;
  mimeType: string;
}) {
  const memberId = await requireTester();
  if (!memberId) return { ok: false as const, error: "Acces refuzat." };

  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) {
    return { ok: false as const, error: "Parametri invalizi." };
  }
  await ensureBucket();

  const { sessionId, chunkIndex, mimeType } = parsed.data;
  const path = `${memberId}/${sessionId}/chunk-${String(chunkIndex).padStart(3, "0")}.${EXT[mimeType]}`;
  const { data, error } = await storageAdmin.storage
    .from(CAPTURE_TEST_BUCKET)
    .createSignedUploadUrl(path);
  if (error) return { ok: false as const, error: error.message };

  return { ok: true as const, data: { path, token: data.token } };
}

export async function listSessionChunks(sessionId: string) {
  const memberId = await requireTester();
  if (!memberId) return { ok: false as const, error: "Acces refuzat." };
  if (!z.uuid().safeParse(sessionId).success) {
    return { ok: false as const, error: "Sesiune invalidă." };
  }
  await ensureBucket();

  const { data, error } = await storageAdmin.storage
    .from(CAPTURE_TEST_BUCKET)
    .list(`${memberId}/${sessionId}`, {
      limit: 1000,
      sortBy: { column: "name", order: "asc" },
    });
  if (error) return { ok: false as const, error: error.message };

  return {
    ok: true as const,
    data: {
      chunks: (data ?? []).map((f) => ({
        name: f.name,
        bytes: (f.metadata as { size?: number } | null)?.size ?? 0,
      })),
    },
  };
}
