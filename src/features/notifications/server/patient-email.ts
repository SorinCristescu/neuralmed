import "server-only";

import { eq } from "drizzle-orm";

import {
  postToResend,
  type EmailSender,
  type ResendPost,
  type ResendResult,
} from "@/features/notifications/server/email";
import { countPatientEmailsSentToday, logPatientEmail } from "@/features/notifications/server/patient-email-log";
import type { PatientEmailKind, PatientEmailOutcome } from "@/features/notifications/patient-email-kinds";
import { DEMO_MAIL_DAILY_CAP, demoMailAddressAllowed, demoSubject } from "@/lib/demo/mail";
import { keepDemoMail } from "@/lib/demo/mailbox";
import { demoMailFetch, isDemo } from "@/lib/demo/mode";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// The one sender of e-mail to a Pacient (ticket #68, spec #65). Every such
// e-mail leaves from „Cabinet X (prin NeuralMed)” <programari@neuralmed.io>
// and writes one row in the jurnalul emailurilor, whatever happens: sent,
// failed (no Resend key, an HTTP error, no answer within 5 s) or, on the
// demo, skipped.
// A send never fails because the log did; a log write never fakes a send.
//
// Callers take a PatientEmailSender so tests can collect the e-mails instead
// of sending them; the log's own tests inject the Resend endpoint instead.

export const PATIENT_EMAIL_ADDRESS = "programari@neuralmed.io";

/** How long Resend gets to answer before the send counts as failed ("network"). */
export const PATIENT_EMAIL_TIMEOUT_MS = 5000;

export type PatientEmail = Parameters<EmailSender>[0] & {
  kind: PatientEmailKind;
  practiceId: string;
};

/** true when Resend accepted the message. */
export type PatientEmailSender = (email: PatientEmail) => Promise<boolean>;

/** "Cabinet X (prin NeuralMed)" <programari@neuralmed.io>, quoted for RFC 5322. */
export function patientEmailFrom(practiceName: string): string {
  const name = `${practiceName.replace(/[\r\n]+/g, " ").trim()} (prin NeuralMed)`.replace(/[\\"]/g, "\\$&");
  return `"${name}" <${PATIENT_EMAIL_ADDRESS}>`;
}

export function createPatientEmailSender(
  deps: {
    post?: ResendPost;
    apiKey?: () => string | undefined;
    timeoutMs?: number;
    /** The demo inbox writer; tests collect instead. */
    keepDemoMail?: typeof keepDemoMail;
  } = {},
): PatientEmailSender {
  return async (email) => {
    const demo = isDemo();
    const keep = deps.keepDemoMail ?? keepDemoMail;
    const record = async (outcome: PatientEmailOutcome, extra: { error?: string; resendId?: string | null } = {}) => {
      await logPatientEmail({ kind: email.kind, practiceId: email.practiceId, to: email.to, outcome, ...extra }).catch(
        (err: unknown) => {
          console.error(`[patient-email] log write failed (${email.kind}):`, err instanceof Error ? err.message : err);
        },
      );
      // The demo's simulated inbox (#95) keeps every e-mail, sent or not.
      if (demo) {
        await keep({
          practiceId: email.practiceId,
          kind: email.kind,
          to: email.to,
          subject: demoSubject(email.subject),
          html: email.html,
          text: email.text,
          outcome,
        }).catch((err: unknown) => {
          console.error(`[patient-email] demo inbox write failed (${email.kind}):`, err instanceof Error ? err.message : err);
        });
      }
    };

    // The demo sends for real only to a real-looking address, marked [Demo],
    // at most DEMO_MAIL_DAILY_CAP a day per Cabinet (lib/demo/mail.ts); a
    // seed patient's address is never reached.
    if (demo && !demoMailAddressAllowed(email.to)) {
      await record("skipped", { error: "demo_address" });
      return false;
    }
    if (demo && (await countPatientEmailsSentToday(email.practiceId)) >= DEMO_MAIL_DAILY_CAP) {
      console.warn(`[patient-email] demo cabinet ${email.practiceId}: daily e-mail limit reached`);
      await record("skipped", { error: "demo_cap" });
      return false;
    }

    const [practice] = await db1
      .select({ name: practices.name })
      .from(practices)
      .where(eq(practices.id, email.practiceId))
      .limit(1);
    const message = {
      to: email.to,
      subject: demo ? demoSubject(email.subject) : email.subject,
      text: email.text,
      html: email.html,
      attachments: email.attachments,
      headers: email.headers,
      from: patientEmailFrom(practice?.name ?? "Cabinetul dumneavoastră"),
    };

    let result: ResendResult;
    try {
      result = await postToResend(message, {
        post: deps.post ?? (demo ? demoMailFetch : fetch),
        apiKey: (deps.apiKey ?? (() => process.env.RESEND_API_KEY))(),
        signal: AbortSignal.timeout(deps.timeoutMs ?? PATIENT_EMAIL_TIMEOUT_MS),
      });
    } catch (err) {
      console.error(`[patient-email] ${email.kind}: Resend unreachable:`, err instanceof Error ? err.message : err);
      await record("failed", { error: "network" });
      return false;
    }
    if (!result.ok) {
      if (result.error === "no_key") console.error(`[patient-email] ${email.kind}: RESEND_API_KEY is not set`);
      await record("failed", { error: result.error });
      return false;
    }
    await record("sent", { resendId: result.id });
    return true;
  };
}

export const sendPatientEmail: PatientEmailSender = createPatientEmailSender();
