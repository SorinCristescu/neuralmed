"use server";

import { z } from "zod";

import {
  addLabResultForContext,
  confirmLabResultForContext,
  listPatientLabResultsForContext,
  searchLabCatalogue,
  type LabResultView,
} from "@/features/lab/server/results";
import {
  deleteLabDocumentForContext,
  listLabDocumentsForContext,
  MAX_LAB_DOC_BYTES,
  uploadLabDocumentForContext,
  type LabDocumentView,
} from "@/features/lab/server/documents";
import { sendLabAvailabilityNotification } from "@/features/notifications/server/labs";
import { inngest } from "@/inngest/client";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";

// Lab results actions (W2 + TASK-094). Physician-only — results are
// clinical record content.

type ErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE";
const fail = (code: ErrorCode, message: string) =>
  ({ ok: false as const, error: { code, message } });
const FORBIDDEN = fail("FORBIDDEN", "Doar medicii înregistrează rezultate de analize.");

async function requirePhysician(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return isPhysician(ctx) ? ctx : null;
}

const addSchema = z.object({
  patientId: z.uuid(),
  labTestRef: z.uuid().nullable(),
  testName: z.string().max(255),
  performedByLab: z.string().trim().min(2).max(160),
  collectedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  valueText: z.string().min(1).max(255),
  unit: z.string().max(60).nullable(),
  referenceRange: z.string().max(160).nullable(),
  note: z.string().max(2000).nullable(),
});

export async function addLabResult(input: z.infer<typeof addSchema>) {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await addLabResultForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { resultId: result.resultId } };
}

const confirmSchema = z.object({
  resultId: z.uuid(),
  // The availability nudge (TASK-094) rides the human confirmation and is
  // opt-in per confirm — never automatic.
  notifyPatient: z.boolean(),
});

export async function confirmLabResult(input: z.infer<typeof confirmSchema>) {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await confirmLabResultForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);

  let notified = false;
  if (parsed.data.notifyPatient) {
    try {
      const outcome = await sendLabAvailabilityNotification(ctx, {
        patientId: result.patientId,
      });
      notified = outcome.sent;
    } catch (err) {
      // The confirmation is durable; the nudge is best-effort.
      console.error(
        "[labs] availability notification failed:",
        err instanceof Error ? err.message : err,
      );
    }
  }
  return { ok: true as const, data: { notified } };
}

const listSchema = z.object({ patientId: z.uuid() });

export async function listPatientLabResults(
  input: z.infer<typeof listSchema>,
): Promise<{ ok: true; results: LabResultView[] } | ReturnType<typeof fail>> {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  return {
    ok: true as const,
    results: await listPatientLabResultsForContext(ctx, parsed.data),
  };
}

// --- lab documents (0056): uploaded PDF/image reports ----------------------

// FormData, not JSON: the file rides the multipart body of the server action.
export async function uploadLabDocument(formData: FormData) {
  const patientId = formData.get("patientId");
  const file = formData.get("file");
  if (
    typeof patientId !== "string" ||
    !z.uuid().safeParse(patientId).success ||
    !(file instanceof File)
  ) {
    return fail("VALIDATION", "Date invalide.");
  }
  if (file.size === 0 || file.size > MAX_LAB_DOC_BYTES) {
    return fail("VALIDATION", "Fișierul trebuie să aibă între 1 octet și 10 MB.");
  }
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await uploadLabDocumentForContext(ctx, {
    patientId,
    fileName: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  if (!result.ok) return fail(result.error.code, result.error.message);

  // Kick off extraction (0057): the bulletin's values land as DRAFT results
  // the physician confirms one by one. Best-effort — the stored document is
  // the durable outcome; a lost event just means manual entry, as before.
  try {
    await inngest.send({
      name: "lab/document.uploaded",
      data: {
        practiceId: ctx.practiceId,
        physicianId: ctx.memberId,
        patientId,
        documentId: result.document.id,
      },
    });
  } catch (err) {
    console.error(
      "[labs] extraction event failed (document stored):",
      err instanceof Error ? err.message : err,
    );
  }
  return { ok: true as const, document: result.document };
}

export async function listLabDocuments(
  input: z.infer<typeof listSchema>,
): Promise<{ ok: true; documents: LabDocumentView[] } | ReturnType<typeof fail>> {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  return {
    ok: true as const,
    documents: await listLabDocumentsForContext(ctx, parsed.data),
  };
}

const deleteDocSchema = z.object({ documentId: z.uuid() });

export async function deleteLabDocument(
  input: z.infer<typeof deleteDocSchema>,
): Promise<{ ok: true } | ReturnType<typeof fail>> {
  const parsed = deleteDocSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const result = await deleteLabDocumentForContext(ctx, parsed.data);
  if (!result.ok) return fail("GONE", "Documentul nu a fost găsit.");
  return { ok: true as const };
}

const searchSchema = z.object({ q: z.string().max(120) });

export async function searchLabTests(input: z.infer<typeof searchSchema>) {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, hits: [] };
  const ctx = await requirePhysician();
  if (!ctx) return { ok: false as const, hits: [] };
  return { ok: true as const, hits: await searchLabCatalogue(parsed.data.q) };
}
