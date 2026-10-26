import "server-only";

import { eq, sql } from "drizzle-orm";

import { dispatchSettingsFrom } from "@/features/onboarding/dispatch-settings";
import {
  decideFormReply,
  formChoiceLine,
  formStepOpening,
  type FormChannels,
  type FormChoice,
} from "@/features/reception/formStep";
import { loadConversation } from "@/features/reception/server/conversation";
import { classifyReconfirmReply } from "@/features/reception/server/reconfirm";
import { outboundSenderFor } from "@/features/reception/server/telephony";
import { emit, type ReceptionHooks } from "@/features/reception/server/trace";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Database side of the pre-consultation form step (formStep.ts has the
// wording and the da/nu rules). The booking already minted a form invitation
// with the caller's phone and the email given at the booking
// (assignForAppointment). An email on it is used without a question; else
// the patient's answer re-routes it: WhatsApp keeps it as is, "at the
// cabinet" revokes the link. send-invitations.ts delivers what is left.

export type FormStepState = FormChannels & {
  appointmentId: string;
  invitationId: string;
  /** The invitation already carries an email (given at the booking, #76). */
  emailOnFile?: boolean;
  at: string;
};

/**
 * The step for a booking, or null when it does not apply: a returning patient
 * (an earlier appointment at this cabinet) or nothing to fill in remotely
 * (no live, unsent invitation).
 */
export async function prepareFormStep(input: {
  practiceId: string;
  appointmentId: string;
  testMode?: boolean;
}): Promise<FormStepState | null> {
  const earlier = (await db1.execute(sql`
    select count(*)::int as n
    from tier1.appointments a
    where a.practice_id = ${input.practiceId}
      and a.id <> ${input.appointmentId}
      and a.patient_ref = (
        select patient_ref from tier1.appointments where id = ${input.appointmentId}
      )
  `)) as unknown as { n: number }[];
  if ((earlier[0]?.n ?? 0) > 0) return null;

  const invitation = (await runWithAuditedSystemContext(
    input.practiceId,
    { action: "invitation.read", resourceTable: "tier2.patient_invitation" },
    (tx) =>
      tx.execute(sql`
        select id, nullif(btrim(email), '') is not null as has_email
        from tier2.patient_invitation
        where appointment_ref = ${input.appointmentId}
          and status in ('sent', 'opened')
          and sent_at is null
          and expires_at > now()
        limit 1
      `),
  )) as unknown as { id: string; has_email: boolean }[];
  if (!invitation[0]) return null;

  const [practice] = await db1
    .select({ settings: practices.settings })
    .from(practices)
    .where(eq(practices.id, input.practiceId))
    .limit(1);
  const allowed = new Set(
    Object.values(dispatchSettingsFrom(practice?.settings).kinds)
      .filter((k) => k.enabled)
      .flatMap((k) => k.channels),
  );
  // WhatsApp needs a registered sender. The lab's test cabinet has none on
  // purpose, so in test mode the question is still asked.
  const whatsapp =
    allowed.has("whatsapp") && (input.testMode || (await outboundSenderFor(input.practiceId)) !== null);

  return {
    appointmentId: input.appointmentId,
    invitationId: invitation[0].id,
    whatsapp,
    // The email is asked at the booking (ticket #76), not here: the link goes
    // by email only to an address the caller gave then.
    email: allowed.has("email") && invitation[0].has_email,
    emailOnFile: invitation[0].has_email,
    at: new Date().toISOString(),
  };
}

/** Re-routes the booking's invitation to the channel the patient chose. */
export async function applyFormChoice(
  practiceId: string,
  step: Pick<FormStepState, "invitationId">,
  choice: FormChoice,
): Promise<void> {
  if (choice.channel === "whatsapp") return; // minted with the caller's phone
  await runWithAuditedSystemContext(
    practiceId,
    {
      action: "invitation.write",
      resourceTable: "tier2.patient_invitation",
      resourceId: step.invitationId,
    },
    async (tx) => {
      if (choice.channel === "in_office") {
        await tx.execute(sql`
          update tier2.patient_invitation
          set status = 'revoked', updated_at = now()
          where id = ${step.invitationId} and sent_at is null
        `);
        return;
      }
      // No WhatsApp: the link goes by e-mail only, and the address is kept
      // on the patient record (never overwriting one already there).
      await tx.execute(sql`
        update tier2.patient_invitation
        set email = ${choice.email}, phone = null, channels = '{email}', updated_at = now()
        where id = ${step.invitationId} and sent_at is null
      `);
      await tx.execute(sql`
        update tier2.patients
        set email = ${choice.email}
        where id = (select patient_id from tier2.patient_invitation where id = ${step.invitationId})
          and (email is null or btrim(email) = '')
      `);
    },
  );
}

export async function setFormStep(
  practiceId: string,
  conversationId: string,
  step: FormStepState | null,
): Promise<void> {
  const value = step ? JSON.stringify(step) : "null";
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
        set state = jsonb_set(coalesce(state, '{}'::jsonb), '{formStep}', ${value}::jsonb)
        where id = ${conversationId} and practice_id = ${practiceId}
      `),
  );
}

/**
 * After a new patient's phone booking: opens the step and returns the line
 * to say after "Gata, v-am programat…", or null when there is no step.
 * Best-effort — a failure here never unwinds the booking.
 */
export async function openFormStep(
  input: { practiceId: string; conversationId: string; appointmentId: string },
  hooks: ReceptionHooks = {},
): Promise<string | null> {
  try {
    const step = await prepareFormStep({ ...input, testMode: hooks.testMode });
    if (!step) return null;
    const opening = formStepOpening(step, { emailOnFile: step.emailOnFile });
    if (opening.resolved === "email") {
      // The invitation was minted with the email on the Fișă: nothing to re-route.
      emit(hooks, { type: "guard", guard: "form_step", detail: "email" });
    } else if (opening.resolved) {
      await applyFormChoice(input.practiceId, step, { channel: "in_office" });
      emit(hooks, { type: "guard", guard: "form_step", detail: "in_office" });
    } else {
      await setFormStep(input.practiceId, input.conversationId, step);
      emit(hooks, { type: "guard", guard: "form_step", detail: step.whatsapp ? "ask_whatsapp" : "ask_email" });
    }
    return opening.line;
  } catch (err) {
    console.error("[reception] form step failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Ends the step with the patient's choice; returns the line to say. */
export async function finishFormStep(
  practiceId: string,
  conversationId: string,
  step: FormStepState,
  choice: FormChoice,
): Promise<string> {
  await applyFormChoice(practiceId, step, choice);
  await setFormStep(practiceId, conversationId, null);
  return formChoiceLine(choice);
}

/**
 * A plain da/nu to the step's own question, decided before the model runs.
 * Null = no step open, or an answer the model should handle.
 */
export async function handleFormStepReply(
  input: { practiceId: string; conversationId: string; body: string },
  hooks: ReceptionHooks = {},
): Promise<string | null> {
  const conversation = await loadConversation(input.practiceId, input.conversationId);
  const step = conversation?.state.formStep;
  if (!conversation || !step || conversation.state.botFrozen) return null;
  const lastAgent = [...conversation.messages].reverse().find((m) => m.role === "agent")?.body ?? "";
  const decision = decideFormReply(lastAgent, classifyReconfirmReply(input.body), step);
  if (!decision) return null;
  emit(hooks, { type: "guard", guard: "form_step", detail: decision.detail });
  if ("say" in decision) return decision.say;
  return finishFormStep(input.practiceId, input.conversationId, step, decision.resolve);
}
