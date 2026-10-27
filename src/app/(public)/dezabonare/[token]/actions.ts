"use server";

import { honourUnsubscribe } from "@/features/recall/server/recall";
import { unsubscribeSecret } from "@/features/workflows/server/outreach";
import { readUnsubscribeToken } from "@/features/workflows/unsubscribe";

// The "Dezabonează-mă" button on /dezabonare/<token>. The token is the
// signed address and list (and, for a cabinet's recall, its scope), so it can
// only ever unsubscribe its own address.
export async function confirmUnsubscribe(token: string): Promise<{ ok: boolean }> {
  const target = readUnsubscribeToken(token, unsubscribeSecret());
  if (!target) return { ok: false };
  return { ok: await honourUnsubscribe(target) };
}
