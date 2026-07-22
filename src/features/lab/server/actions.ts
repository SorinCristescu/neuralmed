"use server";

import { z } from "zod";

import {
  addLabResultForContext,
  confirmLabResultForContext,
  listPatientLabResultsForContext,
  searchLabCatalogue,
  type LabResultView,
} from "@/features/lab/server/results";
import { sendLabAvailabilityNotification } from "@/features/notifications/server/labs";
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

const searchSchema = z.object({ q: z.string().max(120) });

export async function searchLabTests(input: z.infer<typeof searchSchema>) {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, hits: [] };
  const ctx = await requirePhysician();
  if (!ctx) return { ok: false as const, hits: [] };
  return { ok: true as const, hits: await searchLabCatalogue(parsed.data.q) };
}
