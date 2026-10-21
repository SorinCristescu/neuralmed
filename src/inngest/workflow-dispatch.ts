import { PLATFORM_EVENT, type PlatformEventData } from "@/features/workflows/events";
import { dispatchPlatformEvent } from "@/features/workflows/server/dispatch";

import { inngest } from "./client";

// Automatizări (docs/plans/automatizari.md, step 12): a platform event
// starts every active workflow listening for it.
export const workflowDispatch = inngest.createFunction(
  { id: "workflow-dispatch", retries: 2, triggers: [{ event: PLATFORM_EVENT }] },
  async ({ event, step }) =>
    step.run("dispatch", () => dispatchPlatformEvent(event.data as PlatformEventData)),
);
