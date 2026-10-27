"use server";

import { z } from "zod";

import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  listFollowupTemplates,
  scheduleFollowupForContext,
  type FollowupTemplate,
} from "@/features/followup/server/followups";

// Request-path wrappers for follow-up scheduling (TASK-060). Physician-only
// (capture/review/confirm is physician work); Zod-validated. The core logic
// lives in followups.ts so the cron can reuse it without importing a
// "use server" module.
//
// #93: the follow-up is answered in the patient portal, so it is scheduled
// only while the portal exists (PATIENT_ACCOUNTS_ENABLED=1).

type Fail = { ok: false; error: string };
const FORBIDDEN: Fail = { ok: false, error: "Acțiune permisă doar medicului." };

export async function getFollowupTemplates(): Promise<
  { ok: true; portal: boolean; templates: FollowupTemplate[] } | Fail
> {
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return FORBIDDEN;
  if (!patientAccountsEnabled()) return { ok: true, portal: false, templates: [] };
  return { ok: true, portal: true, templates: await listFollowupTemplates(ctx.practiceId) };
}

const scheduleSchema = z.object({
  visitId: z.uuid(),
  templateId: z.uuid(),
  days: z.number().int().min(1).max(90),
});

export async function scheduleFollowup(
  input: z.infer<typeof scheduleSchema>,
): Promise<{ ok: true; scheduledAt: string } | Fail> {
  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return FORBIDDEN;
  if (!patientAccountsEnabled()) return { ok: false, error: "Portalul pacientului nu este încă pornit." };

  const result = await scheduleFollowupForContext(ctx, parsed.data);
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "no_template"
          ? "Formularul de follow-up nu este disponibil."
          : "Vizita nu este confirmată — reîncercați.",
    };
  }
  return { ok: true, scheduledAt: result.scheduledAt };
}
