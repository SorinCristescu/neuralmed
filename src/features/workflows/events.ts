// Platform events a workflow can start on (docs/plans/automatizari.md,
// step 12). Pure: the "Eveniment" node's options and the dispatcher's
// matching read this list; src/lib/platform/events.ts emits them.

export const PLATFORM_EVENTS = [
  { type: "demo.requested", label: "Cerere demo nouă", entity: "demo" },
  { type: "demo.status_changed", label: "Cerere demo: stare schimbată", entity: "demo" },
  { type: "newsletter.subscribed", label: "Abonare la newsletter", entity: "newsletter" },
  { type: "cold.status_changed", label: "Listă cold: stare schimbată", entity: "cold" },
  { type: "cabinet.created", label: "Cabinet nou", entity: "cabinet" },
  { type: "onboarding.completed", label: "Onboarding finalizat", entity: "cabinet" },
  { type: "billing.activated", label: "Abonament activat", entity: "cabinet" },
  { type: "billing.payment_failed", label: "Plată eșuată", entity: "cabinet" },
  { type: "billing.cancelled", label: "Abonament anulat", entity: "cabinet" },
] as const;

export type PlatformEventType = (typeof PLATFORM_EVENTS)[number]["type"];
export type PlatformEventEntity = (typeof PLATFORM_EVENTS)[number]["entity"];

/** Inngest event name for every platform event. */
export const PLATFORM_EVENT = "platform/event";

/**
 * The payload: the event type, the entity's id, and a few non-personal
 * facts the entity row alone cannot tell (the previous status). IDs only:
 * the dispatcher loads the entity (Inngest payload convention).
 */
export type PlatformEventData = {
  type: PlatformEventType;
  id: string;
  [fact: string]: string | number | boolean | null;
};

export function platformEventLabel(type: string): string {
  return PLATFORM_EVENTS.find((e) => e.type === type)?.label ?? type;
}

export function isPlatformEventType(type: string): type is PlatformEventType {
  return PLATFORM_EVENTS.some((e) => e.type === type);
}
