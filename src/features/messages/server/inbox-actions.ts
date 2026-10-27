"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";
import { markThreadReadForContext, replyForContext } from "@/features/messages/server/inbox";

// The cabinet's Mesaje (ticket #90), for the signed-in member. Who may read
// and answer is decided in inbox.ts and, below it, by the database (0125).

const patientId = z.uuid();

export async function replyToPatient(input: { patientId: string; body: string }): Promise<{ ok: boolean }> {
  const id = patientId.safeParse(input.patientId);
  if (!id.success) return { ok: false };
  const ctx = await getPracticeContext();
  const result = await replyForContext(ctx, { patientId: id.data, body: input.body });
  if (result.ok) revalidatePath("/mesaje", "layout");
  return { ok: result.ok };
}

export async function markPatientThreadRead(input: { patientId: string }): Promise<void> {
  const id = patientId.safeParse(input.patientId);
  if (!id.success) return;
  const ctx = await getPracticeContext();
  await markThreadReadForContext(ctx, id.data);
  revalidatePath("/mesaje", "layout");
}
