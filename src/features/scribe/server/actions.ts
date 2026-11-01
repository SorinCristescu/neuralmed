"use server";

import { z } from "zod";

import {
  abortVisitForContext,
  createChunkUploadUrlForContext,
  endVisitForContext,
  getDraftForContext,
  getRecordingStateForContext,
  startCaptureForContext,
  startManualVisitForContext,
  switchToManualForContext,
} from "@/features/scribe/server/capture";
import {
  getReviewForContext,
  reviewFieldForContext,
  reviewIcd10ForContext,
  reviewMedicationLineForContext,
} from "@/features/scribe/server/review";
import { confirmNoteForContext } from "@/features/scribe/server/confirm";
import { addLineToCurrentMedicationForContext } from "@/features/scribe/server/current-medication";
import { getMedicationTargetForContext } from "@/features/scribe/server/medication-target";
import {
  addVisitPickForContext,
  listVisitPicksForContext,
  removeVisitPickForContext,
} from "@/features/scribe/server/visit-picks";
import {
  getManualFormForContext,
  manualNoteForContext,
} from "@/features/scribe/server/manual";
import { getReviewQueueForContext } from "@/features/scribe/server/queue";
import {
  getPlaybackForContext,
  retryProcessingForContext,
} from "@/features/scribe/server/processing";
import { getPreVisitBriefForContext } from "@/features/scribe/server/brief";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import { trackServer } from "@/lib/analytics-server";
import { editDistanceBucket } from "@/lib/text/edit-distance";
import { inngest } from "@/inngest/client";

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
  return isPhysician(ctx) ? ctx : null;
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

// "Consultație fără înregistrare": a visit documented by hand from the start.
export async function startManualVisit(input: z.infer<typeof startSchema>) {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await startManualVisitForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { visitId: result.visitId } };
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

  // Funnel event (TASK-081): a consultation was recorded — IDs only.
  await trackServer("visit_recorded", { practiceId: ctx.practiceId });
  return { ok: true as const, data: {} };
}

// Discards the capture: audio deleted, nothing sent for transcription.
export async function abortVisit(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await abortVisitForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { deletedChunks: result.deletedChunks } };
}

// Capture → manual: the audio is deleted, the visit stays open for a manual note.
export async function switchToManual(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await switchToManualForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { deletedChunks: result.deletedChunks } };
}

export async function getReview(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await getReviewForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: result.data };
}

const reviewFieldSchema = z.object({
  visitId: z.uuid(),
  fieldKey: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64),
  action: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("confirm") }),
    z.object({ kind: z.literal("reject") }),
    z.object({ kind: z.literal("edit"), value: z.unknown() }),
  ]),
});

export async function reviewField(input: z.infer<typeof reviewFieldSchema>) {
  const parsed = reviewFieldSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await reviewFieldForContext(ctx, {
    visitId: parsed.data.visitId,
    fieldKey: parsed.data.fieldKey,
    action: parsed.data.action as
      | { kind: "confirm" }
      | { kind: "reject" }
      | { kind: "edit"; value: unknown },
  });
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { entry: result.entry } };
}

const medicationLineInput = z.object({
  drug: z.string().min(1).max(200),
  dose: z.string().max(120).nullable(),
  frequency: z.string().max(120).nullable(),
  duration: z.string().max(120).nullable(),
  // The nomenclator binding (§6). Without it zod stripped the key and a line
  // picked from the nomenclator reached the server as free text. Existence is
  // checked server-side (lookupMedicine), so a client cannot invent one.
  cimCode: z.string().trim().min(1).max(40).nullable().optional(),
});

const reviewMedicationSchema = z.object({
  visitId: z.uuid(),
  fieldKey: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64),
  lineIndex: z.number().int().min(-1).max(999),
  action: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("confirm") }),
    z.object({ kind: z.literal("reject") }),
    z.object({ kind: z.literal("edit"), line: medicationLineInput }),
    z.object({ kind: z.literal("add"), line: medicationLineInput }),
  ]),
});

export async function reviewMedicationLine(
  input: z.infer<typeof reviewMedicationSchema>,
) {
  const parsed = reviewMedicationSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await reviewMedicationLineForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { entry: result.entry } };
}

// „Adaugă și la medicația curentă” (7.13, #179): a line of the physician's
// own visit goes into the patient's current medication.
const addCurrentSchema = z.object({ visitId: z.uuid(), line: medicationLineInput });

export async function addToCurrentMedication(input: z.infer<typeof addCurrentSchema>) {
  const parsed = addCurrentSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const result = await addLineToCurrentMedicationForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { added: result.added, name: result.name } };
}

// /medications?visit= › „Adaugă la pacient” (7.13, #179): a nomenclator
// medicine onto the visit — a reviewed line of the draft, or a pick saved
// while recording — and, when asked, into the current medication too.
const addMedicineSchema = z.object({
  visitId: z.uuid(),
  line: medicationLineInput.extend({ cimCode: z.string().trim().min(1).max(40) }),
  alsoCurrent: z.boolean(),
});

export async function addMedicineToVisit(input: z.infer<typeof addMedicineSchema>) {
  const parsed = addMedicineSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const { visitId, line, alsoCurrent } = parsed.data;

  const target = await getMedicationTargetForContext(ctx, visitId);
  if (!target) return fail("CONFLICT", "Vizita nu mai primește medicamente din nomenclator.");
  if (target.mode === "review") {
    const added = await reviewMedicationLineForContext(ctx, {
      visitId,
      fieldKey: target.fieldKey!,
      lineIndex: -1,
      action: { kind: "add", line },
    });
    if (!added.ok) return fail(added.error.code, added.error.message);
  } else {
    const picked = await addVisitPickForContext(ctx, { visitId, line });
    if (!picked.ok) return fail(picked.error.code, picked.error.message);
  }

  let current: { added: boolean } | null = null;
  if (alsoCurrent) {
    const r = await addLineToCurrentMedicationForContext(ctx, { visitId, line });
    // The visit line is saved either way; a failed record write is reported.
    current = r.ok ? { added: r.added } : null;
  }
  return { ok: true as const, data: { mode: target.mode, current } };
}

// „Caută medicament” while recording (7.13 b, #179): picks saved on the
// visit, merged with the extraction when the draft is built.
const visitPicksSchema = z.object({ visitId: z.uuid() });

export async function listVisitPicks(input: z.infer<typeof visitPicksSchema>) {
  const parsed = visitPicksSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  return { ok: true as const, data: { picks: await listVisitPicksForContext(ctx, parsed.data.visitId) } };
}

const addPickSchema = z.object({ visitId: z.uuid(), line: medicationLineInput });

export async function addVisitPick(input: z.infer<typeof addPickSchema>) {
  const parsed = addPickSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const result = await addVisitPickForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { picks: result.picks } };
}

const removePickSchema = z.object({ visitId: z.uuid(), pickId: z.uuid() });

export async function removeVisitPick(input: z.infer<typeof removePickSchema>) {
  const parsed = removePickSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const result = await removeVisitPickForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { picks: result.picks } };
}

const reviewIcd10Schema = z.object({
  visitId: z.uuid(),
  fieldKey: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64),
  codes: z.array(z.string().trim().min(2).max(10)).min(1).max(20),
});

export async function reviewIcd10(input: z.infer<typeof reviewIcd10Schema>) {
  const parsed = reviewIcd10Schema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await reviewIcd10ForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { entry: result.entry } };
}

export async function confirmNote(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await confirmNoteForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);

  // Magic-moment funnel pair (TASK-081): the confirm + how much the
  // physician had to edit. IDs and the bucket enum only — never text.
  const aggregate = (
    result.editDistance as {
      aggregate?: { distance: number; aiLength: number };
    } | null
  )?.aggregate;
  const bucket = editDistanceBucket(aggregate);
  await trackServer("draft_confirmed", {
    practiceId: ctx.practiceId,
    editDistanceBucket: bucket,
  });
  await trackServer("edit_distance_bucket", {
    practiceId: ctx.practiceId,
    bucket,
  });

  // note.confirmed seam (IDs only, PHI discipline): the summary job and
  // billing draft consume this later. The note is already committed, so a
  // failed emit is non-fatal — the dashboard reads visits.status regardless.
  try {
    await inngest.send({
      name: "note.confirmed",
      data: {
        visitId: parsed.data.visitId,
        noteId: result.noteId,
        practiceId: ctx.practiceId,
        physicianId: ctx.memberId,
      },
    });
  } catch (err) {
    console.error(
      `[scribe] note.confirmed emit failed for visit ${parsed.data.visitId}:`,
      err,
    );
  }

  return { ok: true as const, data: { noteId: result.noteId } };
}

const manualNoteSchema = z.object({
  visitId: z.uuid(),
  fields: z.record(z.string(), z.unknown()),
});

export async function getManualForm(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await getManualFormForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: result.data };
}

export async function manualNote(input: z.infer<typeof manualNoteSchema>) {
  const parsed = manualNoteSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await manualNoteForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);

  // A manual note also enters the record — same IDs-only seam as confirmNote.
  try {
    await inngest.send({
      name: "note.confirmed",
      data: {
        visitId: parsed.data.visitId,
        noteId: result.noteId,
        practiceId: ctx.practiceId,
        physicianId: ctx.memberId,
        manual: true,
      },
    });
  } catch (err) {
    console.error(
      `[scribe] note.confirmed (manual) emit failed for visit ${parsed.data.visitId}:`,
      err,
    );
  }

  return { ok: true as const, data: { noteId: result.noteId } };
}

export async function getReviewQueue() {
  const ctx = await requirePhysician();
  // Non-physicians have no clinical queue — the dashboard renders their
  // role-appropriate variant (no physician-framed copy).
  if (!ctx) {
    return { ok: true as const, data: { isPhysician: false, items: [] } };
  }

  // A transient DB/RLS/audit failure must not 500 the physician's home route
  // — surface an error state the page can render (and retry via reload).
  try {
    const result = await getReviewQueueForContext(ctx);
    return { ok: true as const, data: { isPhysician: true, items: result.items } };
  } catch (err) {
    console.error("[scribe] getReviewQueue failed:", err);
    return fail("CONFLICT", "Coada de revizuire nu s-a putut încărca.");
  }
}

// TASK-076 recovery pair: retry a flagged pipeline / listen to the
// preserved audio. Both physician-owned (RLS re-checks regardless).

export async function retryProcessing(input: z.infer<typeof visitIdSchema>) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await retryProcessingForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: {} };
}

export async function getRecordingPlayback(
  input: z.infer<typeof visitIdSchema>,
) {
  const parsed = visitIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await getPlaybackForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { chunks: result.chunks } };
}

// TASK-089: pre-visit brief — the physician's own confirmed-notes recap.
const patientIdSchema = z.object({
  patientId: z.uuid(),
  limit: z.number().int().min(1).max(200).optional(),
});

export async function getPreVisitBrief(input: z.infer<typeof patientIdSchema>) {
  const parsed = patientIdSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const brief = await getPreVisitBriefForContext(ctx, parsed.data);
  return { ok: true as const, data: brief };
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
