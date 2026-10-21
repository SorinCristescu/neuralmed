import { sql } from "drizzle-orm";

import { practices } from "@/lib/db/tier1/schema";

// The dedicated "Cabinet Test Recepție" the Platform → Configurare recepție
// chat runs against (docs/plans/receptie-ai-v2.md §11). It lives in the
// PRODUCTION database, so it is marked (settings.receptionTest = true) and
// every platform-wide sweep that bills, reports or lists cabinets skips it.
// It has no cabinet_telephony row: no real call can reach it and no WhatsApp
// can leave it. Created by scripts/create-reception-test-cabinet.ts.

export const RECEPTION_TEST_ORG_ID = "test:reception";

/** True for a practice's settings blob when it is the reception test cabinet. */
export function isReceptionTestSettings(settings: unknown): boolean {
  return (
    typeof settings === "object" &&
    settings !== null &&
    (settings as { receptionTest?: unknown }).receptionTest === true
  );
}

/** SQL condition that keeps every practice EXCEPT the reception test cabinet. */
export const notReceptionTestPractice = sql`coalesce(${practices.settings}->>'receptionTest', 'false') <> 'true'`;

/** The configured test cabinet id (env RECEPTION_TEST_PRACTICE_ID), or null. */
export function receptionTestPracticeId(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.RECEPTION_TEST_PRACTICE_ID?.trim();
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}
