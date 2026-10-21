import "server-only";

import { PLATFORM_EVENT, type PlatformEventData, type PlatformEventType } from "@/features/workflows/events";
import { inngest } from "@/inngest/client";
import { isDemo } from "@/lib/demo/mode";

// Emits a platform event (docs/plans/automatizari.md, step 12): Automatizări
// workflows with a matching "Eveniment" trigger start on it
// (src/inngest/workflow-dispatch.ts). Best-effort by design: the caller has
// already done its work (a demo request is stored, a payment is recorded);
// an event that cannot be sent is logged and never fails that work. The
// demo deployment emits nothing.
export async function emitPlatformEvent(
  type: PlatformEventType,
  data: Omit<PlatformEventData, "type">,
): Promise<void> {
  if (isDemo()) return;
  try {
    await inngest.send({ name: PLATFORM_EVENT, data: { ...data, type } });
  } catch (err) {
    console.error(`[platform-event] ${type} not sent:`, err instanceof Error ? err.message : err);
  }
}
