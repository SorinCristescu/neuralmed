"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { markPortalThreadRead, sendPortalMessage } from "@/features/messages/server/portal";
import { portalContextFromClerk } from "@/features/portal/server/actions";

// The portal's Mesaje (ticket #90).
//
// 🔴 The boundary (see declaration-actions.ts): these take NO context. The
// account comes from the verified Clerk session; portal.ts and the database
// (0125) check that the Pacient is the account's and attends that cabinet.

const thread = z.object({ practiceId: z.uuid(), patientId: z.uuid() });

export async function sendMyMessage(input: { practiceId: string; patientId: string; body: string }): Promise<{ ok: boolean }> {
  const ids = thread.safeParse(input);
  if (!ids.success) return { ok: false };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false };
  const result = await sendPortalMessage(ctx, { ...ids.data, body: input.body });
  if (result.ok) revalidatePath("/portal", "layout");
  return { ok: result.ok };
}

export async function markMyThreadRead(input: { practiceId: string; patientId: string }): Promise<void> {
  const ids = thread.safeParse(input);
  if (!ids.success) return;
  const ctx = await portalContextFromClerk();
  if (!ctx) return;
  await markPortalThreadRead(ctx, ids.data.practiceId, ids.data.patientId);
  revalidatePath("/portal", "layout");
}
