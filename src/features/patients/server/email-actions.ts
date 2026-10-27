"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";

import { refreshUserAccountForPatient } from "@/features/accounts/server/user-accounts";
import { requestPatientAccount } from "@/features/portal/server/account-provision";
import { NO_EMAIL_REASON_REQUIRED } from "@/features/patients/newPatientSchema";
import { canSchedule, NO_ROLE_YET } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// The email on the Fișa (#75, spec #65): Datele de identitate, so any working
// member records it — for a patient in «Lipsește emailul», or to correct one.
// Or the patient truly has none: «Fără email», with the reason, and they get
// nothing automatically. Recording an email clears the mark (0117 trigger).

const withEmail = z.object({
  patientId: z.uuid("Pacientul nu a fost găsit."),
  email: z.string().trim().toLowerCase().pipe(z.email("Adresă de email invalidă.").max(255)),
});
const withoutEmail = z.object({
  patientId: z.uuid("Pacientul nu a fost găsit."),
  noEmail: z.literal(true),
  noEmailReason: z.string().trim().min(1, NO_EMAIL_REASON_REQUIRED).max(200, "Motiv prea lung."),
});

type Input = z.input<typeof withEmail> | z.input<typeof withoutEmail>;
type Result = { ok: true } | { ok: false; error: string };

export async function setPatientEmail(input: Input): Promise<Result> {
  const parsed = "noEmail" in input && input.noEmail ? withoutEmail.safeParse(input) : withEmail.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Date invalide." };
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return { ok: false, error: NO_ROLE_YET };
  const data = parsed.data;
  const email = "email" in data ? data.email : null;
  const noEmailReason = "noEmailReason" in data ? data.noEmailReason : null;

  const updated = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patients", patientId: data.patientId },
    async (tx) => {
      // «Fără email» never erases an email recorded meanwhile (0117).
      const rows = (await tx.execute(sql`
        update tier2.patients
        set email = ${email}, no_email_reason = ${noEmailReason}
        where id = ${data.patientId}
          ${email ? sql`` : sql`and nullif(btrim(email), '') is null`}
        returning id, full_name, phone
      `)) as unknown as { id: string; full_name: string; phone: string | null }[];
      if (rows.length || email) return { rows, hasEmail: false };
      const seen = (await tx.execute(sql`
        select 1 from tier2.patients where id = ${data.patientId}
      `)) as unknown as unknown[];
      return { rows, hasEmail: seen.length > 0 };
    },
  );
  if (updated.hasEmail) return { ok: false, error: "Pacientul are deja un email. Reîncărcați pagina." };
  const row = updated.rows[0];
  if (!row) return { ok: false, error: "Pacientul nu a fost găsit." };
  // A new email gets its Cont de pacient (#83), in the background.
  if (email) await requestPatientAccount(ctx.practiceId, row.id);
  // The tier1 mirror the automations read follows (best effort).
  await refreshUserAccountForPatient({ patientRef: row.id, fullName: row.full_name, phone: row.phone, email }).catch(
    (err: unknown) => console.error("[patient email] user_accounts refresh failed:", err instanceof Error ? err.message : err),
  );
  return { ok: true };
}
