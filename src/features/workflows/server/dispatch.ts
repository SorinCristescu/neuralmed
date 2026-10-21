import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import {
  PLATFORM_EVENTS,
  type PlatformEventData,
  type PlatformEventEntity,
} from "@/features/workflows/events";
import { startRun } from "@/features/workflows/server/runs";
import type { Item } from "@/features/workflows/types";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTargets,
  demoRequests,
  newsletters,
  practices,
  workflows,
  workflowTriggers,
} from "@/lib/db/tier1/schema";

// Platform event → workflow runs (step 12). Every active workflow whose
// "Eveniment" trigger matches the event type gets one live run; its trigger
// item is the entity, loaded here by id (the event itself carries ids only).

const iso = (d: Date | null) => d?.toISOString() ?? null;

async function loadEntity(entity: PlatformEventEntity, id: string): Promise<Item | null> {
  switch (entity) {
    case "demo": {
      const [r] = await db1.select().from(demoRequests).where(eq(demoRequests.id, id)).limit(1);
      return r
        ? {
            id: r.id,
            practiceName: r.practiceName,
            contactName: r.contactName,
            email: r.email,
            phone: r.phone,
            city: r.city,
            address: r.address,
            demoType: r.demoType,
            preferredDates: r.preferredDates,
            preferredSlots: r.preferredSlots,
            message: r.message,
            status: r.status,
            createdAt: iso(r.createdAt),
          }
        : null;
    }
    case "newsletter": {
      const [r] = await db1.select().from(newsletters).where(eq(newsletters.id, id)).limit(1);
      return r
        ? { id: r.id, email: r.email, lang: r.lang, source: r.source, createdAt: iso(r.createdAt), unsubscribedAt: iso(r.unsubscribedAt) }
        : null;
    }
    case "cold": {
      const [r] = await db1.select().from(cabinetTargets).where(eq(cabinetTargets.id, id)).limit(1);
      return r
        ? {
            id: r.id,
            denumire: r.denumire,
            cui: r.cui,
            specialitate: r.specialitate,
            judet: r.judet,
            oras: r.oras,
            emailCabinet: r.emailCabinet,
            telefonReceptie: r.telefonReceptie,
            status: r.status,
          }
        : null;
    }
    case "cabinet": {
      const [r] = await db1.select().from(practices).where(eq(practices.id, id)).limit(1);
      return r
        ? {
            id: r.id,
            name: r.name,
            specialty: r.specialty,
            city: r.city,
            contactEmail: r.contactEmail,
            contactPhone: r.contactPhone,
            subscriptionTier: r.subscriptionTier,
            billingStatus: r.billingStatus,
            onboardingState: r.onboardingState,
            createdAt: iso(r.createdAt),
          }
        : null;
    }
  }
}

/** The active event triggers for an event type. */
export async function matchingEventTriggers(type: string) {
  return db1
    .select({ workflowId: workflowTriggers.workflowId, versionId: workflowTriggers.versionId })
    .from(workflowTriggers)
    .where(
      and(
        eq(workflowTriggers.kind, "event"),
        eq(workflowTriggers.enabled, true),
        sql`${workflowTriggers.config} ->> 'event' = ${type}`,
        inArray(
          workflowTriggers.workflowId,
          db1.select({ id: workflows.id }).from(workflows).where(eq(workflows.status, "active")),
        ),
      ),
    );
}

export async function dispatchPlatformEvent(data: PlatformEventData): Promise<{ started: number }> {
  const def = PLATFORM_EVENTS.find((e) => e.type === data.type);
  if (!def) return { started: 0 };
  const triggers = await matchingEventTriggers(data.type);
  if (triggers.length === 0) return { started: 0 };
  const entity = await loadEntity(def.entity, data.id);
  if (!entity) return { started: 0 };
  // Facts on the event (status, previousStatus) override nothing on the entity.
  const facts: Item = Object.fromEntries(Object.entries(data).filter(([k]) => k !== "type" && k !== "id"));
  const triggerData: Item = { event: data.type, ...facts, ...entity };
  for (const t of triggers) {
    await startRun({
      workflowId: t.workflowId,
      mode: "live",
      triggerKind: "event",
      triggerData,
      source: { versionId: t.versionId },
    });
  }
  return { started: triggers.length };
}
