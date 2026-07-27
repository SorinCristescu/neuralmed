import { isNotNull } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony } from "@/lib/db/tier1/schema";
import { reportOps } from "@/lib/observability/alerts";

import { inngest } from "./client";

// Nightly reconcile of reception numbers against the numbers Twilio actually
// owns. Activation is a manual superAdmin switch (so ops is never blocked on
// an API); this job is the auditing half — it catches a number marked active
// that Twilio does not own, which would silently blackhole a practice's
// inbound calls and messages.
//
// DELIBERATELY REPORT-ONLY. It never flips a flag:
//   * de-activating on an API hiccup would take a working practice offline —
//     far worse than the drift it is trying to report;
//   * auto-activating would defeat the point of a human confirming the port
//     actually completed.
// A human resolves the alert in Platform → Clienți.
//
// Fails soft when Twilio credentials are absent (local dev), rather than
// alerting on every practice.

const TWILIO_API = "https://api.twilio.com/2010-04-01";
const PAGE_SIZE = 1000;

/** Every phone number our Twilio account owns, E.164, or null if unavailable. */
export async function twilioOwnedNumbers(
  fetchFn: typeof fetch = fetch,
): Promise<Set<string> | null> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return null; // not configured — nothing to reconcile

  const owned = new Set<string>();
  let url:
    | string
    | null = `${TWILIO_API}/Accounts/${sid}/IncomingPhoneNumbers.json?PageSize=${PAGE_SIZE}`;
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");

  while (url) {
    const res = await fetchFn(url, {
      headers: { Authorization: `Basic ${auth}` },
    });
    // Status only — a Twilio error body can carry account details.
    if (!res.ok) throw new Error(`twilio numbers HTTP ${res.status}`);
    const page = (await res.json()) as {
      incoming_phone_numbers?: { phone_number?: string }[];
      next_page_uri?: string | null;
    };
    for (const n of page.incoming_phone_numbers ?? []) {
      if (n.phone_number) owned.add(n.phone_number);
    }
    url = page.next_page_uri ? `https://api.twilio.com${page.next_page_uri}` : null;
  }
  return owned;
}

export type ReconcileResult = {
  checked: number;
  drifted: string[]; // practice ids marked active whose number we don't own
  skipped?: "not_configured";
};

export async function reconcileReceptionNumbers(
  fetchFn: typeof fetch = fetch,
): Promise<ReconcileResult> {
  const owned = await twilioOwnedNumbers(fetchFn);
  if (!owned) return { checked: 0, drifted: [], skipped: "not_configured" };

  const rows = await db1
    .select({
      id: cabinetTelephony.practiceId,
      phone: cabinetTelephony.twilioNumber,
      active: cabinetTelephony.aiReceptionEnabled,
    })
    .from(cabinetTelephony)
    .where(isNotNull(cabinetTelephony.twilioNumber));

  const drifted: string[] = [];
  for (const row of rows) {
    if (!row.active || !row.phone) continue;
    if (!owned.has(row.phone)) drifted.push(row.id);
  }

  for (const practiceId of drifted) {
    // IDs only — the number itself is business data we keep out of Sentry.
    reportOps("reception_number_drift", { practiceId });
  }
  return { checked: rows.length, drifted };
}

export const reconcileReceptionNumbersFn = inngest.createFunction(
  // 03:00 UTC daily — drift is an ops alert, not an incident; overnight is
  // soon enough and keeps the Twilio call off peak hours.
  { id: "reconcile-reception-numbers", retries: 2, triggers: [{ cron: "0 3 * * *" }] },
  async ({ step }) => {
    const result = await step.run("reconcile", () => reconcileReceptionNumbers());
    return { ok: true, ...result };
  },
);
