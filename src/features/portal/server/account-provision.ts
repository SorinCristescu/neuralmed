import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import { eq, sql } from "drizzle-orm";

import { sendViaResend, type EmailSender } from "@/features/notifications/server/email";
import { portalWelcomeEmail } from "@/features/portal/welcome-email";
import { inngest } from "@/inngest/client";
import { PATIENT_USER_TYPE } from "@/lib/auth/account-kind";
import { isDemo } from "@/lib/demo/mode";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// The Cont de pacient, created by itself (ticket #83, spec #66): when a
// cabinet registers a Pacient with an email, or completes the email, the
// address gets an account in the patient portal (Clerk, no password: the
// patient signs in with a code by email) and one welcome e-mail. One account
// per address, one welcome per account. Linking the account to its Pacienți
// happens when it signs in, under its own verified email (session.ts).
//
// Switched off unless PATIENT_ACCOUNTS_ENABLED=1: real patients get nothing
// until the captain turns it on, and the demo never does (its Pacient
// persona and simulated inbox are #95).

export function patientAccountsEnabled(): boolean {
  return process.env.PATIENT_ACCOUNTS_ENABLED === "1" && !isDemo();
}

/** Ask for the account in the background. Best-effort: registration never waits on it. */
export async function requestPatientAccount(practiceId: string, patientId: string): Promise<void> {
  if (!patientAccountsEnabled()) return;
  try {
    await inngest.send({ name: "patient/account.ensure", data: { practiceId, patientId } });
  } catch (err) {
    console.error("patient account request failed", err);
  }
}

/** The Clerk operations this needs; tests pass their own. */
export type AccountStore = {
  findByEmail: (email: string) => Promise<{ id: string; welcomed: boolean } | null>;
  create: (input: { email: string; firstName?: string; lastName?: string }) => Promise<{ id: string }>;
  markWelcomed: (userId: string) => Promise<void>;
};

const WELCOMED = "nmPortalWelcomedAt";

export const clerkAccounts: AccountStore = {
  async findByEmail(email) {
    const user = (await (await clerkClient()).users.getUserList({ emailAddress: [email] })).data[0];
    return user ? { id: user.id, welcomed: Boolean((user.privateMetadata as Record<string, unknown>)?.[WELCOMED]) } : null;
  },
  async create({ email, firstName, lastName }) {
    const user = await (await clerkClient()).users.createUser({
      emailAddress: [email],
      firstName,
      lastName,
      skipPasswordRequirement: true,
      // A patient's account (#85): sign-in lands it in the portal.
      publicMetadata: PATIENT_USER_TYPE,
    });
    return { id: user.id };
  },
  async markWelcomed(userId) {
    await (await clerkClient()).users.updateUserMetadata(userId, { privateMetadata: { [WELCOMED]: new Date().toISOString() } });
  },
};

export type ProvisionOutcome = "off" | "no_email" | "welcomed" | "already_welcomed" | "not_sent";

export async function ensurePatientAccount(
  input: { practiceId: string; patientId: string },
  deps: { accounts?: AccountStore; send?: EmailSender; enabled?: boolean } = {},
): Promise<ProvisionOutcome> {
  if (!(deps.enabled ?? patientAccountsEnabled())) return "off";
  const accounts = deps.accounts ?? clerkAccounts;
  const send = deps.send ?? sendViaResend;

  const [row] = await runWithAuditedSystemContext(
    input.practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", resourceId: input.patientId },
    async (tx) =>
      (await tx.execute(sql`
        select full_name, first_name, family_name, message_email as email, guardian_email is not null as for_guardian
        from tier2.patients where id = ${input.patientId}
      `)) as unknown as {
        full_name: string;
        first_name: string | null;
        family_name: string | null;
        email: string | null;
        for_guardian: boolean;
      }[],
  );
  // A child with an Aparținător's email (0121): the account is the Aparținător's.
  const email = row?.email?.trim().toLowerCase();
  if (!row || !email) return "no_email";

  // One account per address: the first cabinet creates it, every later one finds it.
  const existing = await accounts.findByEmail(email);
  if (existing?.welcomed) return "already_welcomed";
  const names = row.for_guardian ? {} : { firstName: row.first_name ?? undefined, lastName: row.family_name ?? undefined };
  const account = existing ?? (await accounts.create({ email, ...names }));

  const [practice] = await db1.select({ name: practices.name }).from(practices).where(eq(practices.id, input.practiceId));
  const base = (process.env.APP_URL ?? "https://neuralmed.io").trim().replace(/\/$/, "");
  const mail = portalWelcomeEmail({
    practiceName: practice?.name ?? "Cabinetul dumneavoastră",
    patientName: row.full_name,
    email,
    portalUrl: `${base}/portal`,
    assetBase: process.env.APP_URL,
  });
  if (!(await send({ to: email, ...mail }))) return "not_sent";
  await accounts.markWelcomed(account.id);
  return "welcomed";
}
