"use server";

import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  getVoiceForwarding,
  type VoiceForwarding,
} from "@/features/voice/server/forwarding";

// Operational settings request wrapper (TASK-075). Admin-only (operational
// config is a management surface). Returns null for non-admins → the page
// 404s.
export async function getVoiceForwardingSettings(): Promise<VoiceForwarding | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  return getVoiceForwarding(ctx.practiceId);
}
