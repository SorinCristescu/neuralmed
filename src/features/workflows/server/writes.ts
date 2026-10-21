import "server-only";

import { eq } from "drizzle-orm";

import { extendDemoAccessOnConfirm } from "@/features/demo/server/access";
import { addActivity, setTargetStatus } from "@/features/platform/server/campaigns";
import { setDemoBookingStatus } from "@/features/platform/server/demo";
import type { PipelineStatus } from "@/features/platform/campaigns-shared";
import { NodeError } from "@/features/workflows/registry";
import type { WriteTarget } from "@/features/workflows/writes";
import { logPlatformAction } from "@/lib/db/audit/log";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTargets } from "@/lib/db/tier1/schema";

// The database writes a workflow may make (step 17), through the same
// functions the platform pages use: a cold-list status change still checks
// the opt-out registry and logs the activity, a confirmed demo still
// extends the prospect's access, and both still emit their platform events.
// Every write is audited with the workflow as the actor.

const ACTOR = "Automatizări";

export async function applyWrite(input: {
  workflowId: string;
  runId: string;
  target: WriteTarget;
  id: string | null;
  values: Record<string, unknown>;
}): Promise<{ id: string }> {
  const { target, values } = input;
  let resourceId: string;
  if (target === "lista_cold") {
    const id = input.id!;
    if (typeof values.status === "string") {
      const res = await setTargetStatus(id, values.status as PipelineStatus, ACTOR);
      if (!res.ok) {
        throw new NodeError(
          res.reason === "opted_out"
            ? "Cabinetul figurează în registrul de opt-out; nu poate fi contactat."
            : res.reason === "gone"
              ? "Cabinetul nu mai există în Listă cold."
              : "Starea nu a putut fi schimbată.",
        );
      }
    }
    if (typeof values.notes === "string") {
      await db1.update(cabinetTargets).set({ notes: values.notes }).where(eq(cabinetTargets.id, id));
    }
    resourceId = id;
  } else if (target === "cereri_demo") {
    const id = input.id!;
    const status = values.status as "new" | "confirmed" | "done" | "cancelled";
    await setDemoBookingStatus(id, status);
    if (status === "confirmed") await extendDemoAccessOnConfirm(id).catch(() => undefined);
    resourceId = id;
  } else {
    await addActivity(String(values.targetId), String(values.kind), String(values.summary), ACTOR);
    resourceId = String(values.targetId);
  }
  await logPlatformAction({
    actorClerkId: `workflow:${input.workflowId}`,
    action: `${target}.write`,
    resourceType: target,
    resourceId,
  });
  return { id: resourceId };
}
