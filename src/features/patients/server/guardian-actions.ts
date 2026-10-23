"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";

import { guardianSchema } from "@/features/patients/newPatientSchema";
import { canSchedule, NO_ROLE_YET } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { toE164 } from "@/lib/phone";

// The Aparținător on the Fișa (spec #1, D10): Datele de identitate, so any
// working member records it. A patient with no phone of their own takes the
// Aparținător's: messages about the child go there.

const schema = z.object({ patientId: z.uuid(), guardian: guardianSchema });

type Result = { ok: true } | { ok: false; error: string };

export async function setGuardian(input: z.infer<typeof schema>): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Completați numele, relația și telefonul aparținătorului." };
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return { ok: false, error: NO_ROLE_YET };
  const phone = toE164(parsed.data.guardian.phone);
  if (!phone) return { ok: false, error: "Telefonul aparținătorului nu este valid." };
  const guardian = { ...parsed.data.guardian, phone };

  const updated = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patients", patientId: parsed.data.patientId },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.patients
        set legal_guardian = ${JSON.stringify(guardian)}::jsonb,
            phone = coalesce(phone, ${phone})
        where id = ${parsed.data.patientId}
        returning id
      `)) as unknown as { id: string }[],
  );
  return updated.length ? { ok: true } : { ok: false, error: "Pacientul nu a fost găsit." };
}
