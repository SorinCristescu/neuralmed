import "server-only";

import { desc, eq } from "drizzle-orm";

import type { PatientEmailOutcome } from "@/features/notifications/patient-email-kinds";
import { db1 } from "@/lib/db/tier1/client";
import { demoMailbox } from "@/lib/db/tier1/schema";
import { isDemo } from "@/lib/demo/mode";

// The demo's simulated inbox (#95, migration 0150): every e-mail the demo
// sends or keeps back for a Pacient, as the patient would see it. The one
// patient sender writes it; Configurator demo › Emailuri către pacienți reads
// it. Never written off the demo.

export type DemoMail = {
  id: string;
  kind: string;
  recipient: string;
  subject: string;
  html: string | null;
  text: string;
  outcome: PatientEmailOutcome;
  createdAt: string;
};

/** How many the inbox shows: the newest. */
export const DEMO_MAILBOX_LIMIT = 50;

export async function keepDemoMail(mail: {
  practiceId: string;
  kind: string;
  to: string;
  subject: string;
  html?: string;
  text: string;
  outcome: PatientEmailOutcome;
}): Promise<void> {
  if (!isDemo()) return;
  await db1.insert(demoMailbox).values({
    practiceId: mail.practiceId,
    kind: mail.kind,
    recipient: mail.to.slice(0, 320),
    subject: mail.subject,
    html: mail.html ?? null,
    text: mail.text,
    outcome: mail.outcome,
  });
}

export async function listDemoMail(practiceId: string): Promise<DemoMail[]> {
  if (!isDemo()) return [];
  const rows = await db1
    .select()
    .from(demoMailbox)
    .where(eq(demoMailbox.practiceId, practiceId))
    .orderBy(desc(demoMailbox.createdAt))
    .limit(DEMO_MAILBOX_LIMIT);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    recipient: r.recipient,
    subject: r.subject,
    html: r.html,
    text: r.text,
    outcome: r.outcome as PatientEmailOutcome,
    createdAt: r.createdAt.toISOString(),
  }));
}
