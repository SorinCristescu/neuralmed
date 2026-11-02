import type { Outcome } from "@/features/telemedicine/outcome";

// «Nu s-a ținut» (#256, Q-B9, Q-E2). Pure and client-safe: the portal, the
// cabinet's page and the Platform share the words and the rules.

/** How long after the close the patient may say it did not happen. */
export const REPORT_WINDOW_HOURS = 24;

export const REPORT_REASONS = {
  not_held: "Teleconsultația nu a avut loc",
  cut_short: "S-a întrerupt și nu s-a mai reluat",
  no_doctor: "Nu am vorbit cu medicul",
  other: "Alt motiv",
} as const;

export type ReportReason = keyof typeof REPORT_REASONS;

export function isReportReason(key: string): key is ReportReason {
  return Object.hasOwn(REPORT_REASONS, key);
}

export type ReportDecision = "held" | "not_held";

export const DECISION_LABEL: Record<ReportDecision, string> = {
  held: "S-a ținut",
  not_held: "Nu s-a ținut",
};

/** Only a Teleconsultație marked held can be contested, and only within 24 h. */
export function canReportNotHeld(o: { outcome: Outcome; decidedAt: Date } | null, now: Date = new Date()): boolean {
  if (!o || (o.outcome !== "completed" && o.outcome !== "converted")) return false;
  return now.getTime() - o.decidedAt.getTime() <= REPORT_WINDOW_HOURS * 3_600_000;
}

/** Whose turn it is: the cabinet answers first, then the Platform decides. */
export function reportStage(r: { cabinetAnsweredAt: Date | string | null; decision: ReportDecision | string | null }): "cabinet" | "platform" | "decided" {
  if (r.decision) return "decided";
  return r.cabinetAnsweredAt ? "platform" : "cabinet";
}
