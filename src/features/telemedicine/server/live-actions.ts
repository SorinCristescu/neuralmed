"use server";

import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { listTeleconsultLive, type LiveItem } from "@/features/telemedicine/server/live";
import { passTestCall } from "@/features/telemedicine/server/test-call";
import { getPracticeContext } from "@/lib/auth/context";

// The shell's live poll and the test call (#253, 5.4b).

const ACTIVE_POLL_MS = 15_000;
const IDLE_POLL_MS = 60_000;

export async function getTeleconsultLive(): Promise<{ enabled: false } | { enabled: true; items: LiveItem[]; pollMs: number }> {
  if (!telemedicineEnabled()) return { enabled: false };
  // A poll that lands mid-navigation or as the session lapses has no
  // context: nothing to show, ask again later (no error for a background poll).
  const ctx = await getPracticeContext().catch(() => null);
  if (!ctx) return { enabled: true, items: [], pollMs: IDLE_POLL_MS };
  const items = await listTeleconsultLive(ctx);
  return { enabled: true, items, pollMs: items.length > 0 ? ACTIVE_POLL_MS : IDLE_POLL_MS };
}

export async function completeTestCall(): Promise<{ ok: true } | { ok: false; message: string }> {
  return passTestCall(await getPracticeContext());
}
