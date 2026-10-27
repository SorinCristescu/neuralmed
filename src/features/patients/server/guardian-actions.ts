"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";

import { guardianSchema } from "@/features/patients/newPatientSchema";
import { guardianRecord } from "@/features/patients/server/identity";
import { requestPatientAccount } from "@/features/portal/server/account-provision";
import { canSchedule, NO_ROLE_YET } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { toE164 } from "@/lib/phone";

// The Aparținător on the Fișa (spec #1, D10): Datele de identitate, so any
// working member records it. The child's phone follows the Aparținător when
// it was theirs (or empty): messages about the child go to whoever is the
// Aparținător now. A child's own number stays. The Aparținător's own email
// (0121) receives every email about the child, and their portal account
// sees the child at „Persoane în grijă”.

const schema = z.object({ patientId: z.uuid(), guardian: guardianSchema });

type Result = { ok: true } | { ok: false; error: string };

export async function setGuardian(input: z.infer<typeof schema>): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const badEmail = parsed.error.issues.some((i) => i.path.includes("email"));
    return {
      ok: false,
      error: badEmail ? "Emailul aparținătorului nu este valid." : "Completați numele, relația și telefonul aparținătorului.",
    };
  }
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return { ok: false, error: NO_ROLE_YET };
  const phone = toE164(parsed.data.guardian.phone);
  if (!phone) return { ok: false, error: "Telefonul aparținătorului nu este valid." };
  const guardian = guardianRecord({ ...parsed.data.guardian, phone });

  const updated = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patients", patientId: parsed.data.patientId },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.patients
        set phone = case when phone is null or phone = legal_guardian ->> 'phone' then ${phone} else phone end,
            legal_guardian = ${JSON.stringify(guardian)}::jsonb
        where id = ${parsed.data.patientId}
        returning id
      `)) as unknown as { id: string }[],
  );
  if (!updated.length) return { ok: false, error: "Pacientul nu a fost găsit." };
  if (guardian.email) await requestPatientAccount(ctx.practiceId, parsed.data.patientId);
  return { ok: true };
}
