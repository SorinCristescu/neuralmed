"use server";

import { z } from "zod";

import {
  createChunkUploadUrlForContext,
  endVisitForContext,
  getDraftForContext,
  getRecordingStateForContext,
  startCaptureForContext,
} from "@/features/scribe/server/capture";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";

// Scribe visit-lifecycle actions (TASK-033, PRD § API — scribe). Thin
// Clerk + Zod boundary over capture.ts (context-explicit, isolation-tested).
// Capture/review/confirm is physician-only (PRD § role matrix); RLS
// enforces the same at the DB layer regardless.
//
// PRD signature startCapture({ appointmentId | patientId }): the
// appointmentId arm lands with Phase 3 scheduling — until then callers
// pass patientId + visitTypeId (the version-snapshot source).

export type ActionErrorCode =
  | "FORBIDDEN"
  | "VALIDATION"
  | "CONFLICT"
  | "GONE"
  | "CONSENT_MISSING";
export type ActionFailure = {
  ok: false;
  error: { code: ActionErrorCode; message: string };
};

function fail(code: ActionErrorCode, message: string): ActionFailure {
  return { ok: false, error: { code, message } };
}

const FORBIDDEN = fail(
  "FORBIDDEN",
  "Doar medicii pot folosi captura de consultații.",
);

async function requirePhysician(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return ctx.memberRole === "physician" ? ctx : null;
}

const startSchema = z.object({
  patientId: z.uuid(),
  visitTypeId: z.uuid(),
});

export async function startCapture(input: z.infer<typeof startSchema>) {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await startCaptureForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return {
    ok: true as const,
    data: { visitId: result.visitId, recordingId: result.recordingId },
  };
}

const chunkSchema = z.object({
  visitId: z.uuid(),
  chunkIndex: z.number().int().min(0).max(999),
  mimeType: z.enum(["audio/webm", "audio/mp4", "audio/ogg"]),
});

export async function createVisitChunkUploadUrl(
  input: z.infer<typeof chunkSchema>,
) {
  const parsed = chunkSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await createChunkUploadUrlForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { path: result.path, token: result.token } };
}

const visitIdSchema = z.object({ visitId: z.uuid() });

export async function getRecordingState(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await getRecordingStateForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return {
    ok: true as const,
    data: { uploadedCount: result.uploadedCount, nextIndex: result.nextIndex },
  };
}

export async function endVisit(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await endVisitForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: {} };
}

export async function getDraft(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await getDraftForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: result.data };
}
