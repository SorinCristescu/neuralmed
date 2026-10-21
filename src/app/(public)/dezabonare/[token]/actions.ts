"use server";

import { unsubscribe, unsubscribeSecret } from "@/features/workflows/server/outreach";
import { readUnsubscribeToken } from "@/features/workflows/unsubscribe";

// The "Dezabonează-mă" button on /dezabonare/<token>. The token is the
// signed address and list, so it can only ever unsubscribe its own address.
export async function confirmUnsubscribe(token: string): Promise<{ ok: boolean }> {
  const target = readUnsubscribeToken(token, unsubscribeSecret());
  if (!target) return { ok: false };
  await unsubscribe(target.email, target.list);
  return { ok: true };
}
