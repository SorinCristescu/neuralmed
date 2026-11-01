// Pure: the demo's tier2.notification_events rows (#180) from the blueprint.

import type { DemoPatientEvent } from "@/lib/demo/blueprint/activity";
import type { DemoAt, DemoPhysicianKey } from "@/lib/demo/blueprint/types";
import { json, type Row } from "@/lib/demo/builders/bulk";

export function patientEventRows(input: {
  events: DemoPatientEvent[];
  practiceId: string;
  physicianId: Record<DemoPhysicianKey, string>;
  patientId: Map<string, string>;
  instant: (at: DemoAt) => string;
  newId: () => string;
  /** No event comes from the future (a reset early in the morning). */
  now: Date;
}): Row[] {
  return input.events.map((e) => {
    const at = input.instant(e.createdAt);
    const created = new Date(Math.min(new Date(at).getTime(), input.now.getTime() - 60_000)).toISOString();
    return {
      id: input.newId(),
      practice_id: input.practiceId,
      kind: e.kind,
      physician_id: input.physicianId[e.physician],
      patient_id: input.patientId.get(e.patientKey)!,
      detail: json(patientEventDetail(e, input.instant)),
      created_at: created,
    };
  });
}

/** The event's non-clinical facts, as the app writes them. */
export function patientEventDetail(e: DemoPatientEvent, instant: (at: DemoAt) => string): Record<string, string> {
  return {
    ...(e.startsAt ? { startsAt: instant(e.startsAt) } : {}),
    ...(e.previousStartsAt ? { previousStartsAt: instant(e.previousStartsAt) } : {}),
    ...(e.formName ? { formName: e.formName } : {}),
  };
}
