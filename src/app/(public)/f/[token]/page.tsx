import { redirect } from "next/navigation";

import { InvitationForms } from "@/components/features/onboarding/InvitationForms";
import { FormsMovedToPortal } from "@/components/features/portal/FormsMovedToPortal";
import { exchangeScreenKey, lookupAccessKey } from "@/features/onboarding/server/access-keys";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { resolveInvitation } from "@/features/onboarding/server/invitation";

// The patient-facing form link (0075). Short path on purpose: it is typed by
// hand off a phone screen often enough that /formulare/<64 chars> is worse.
//
// Unauthenticated by design — the token is the credential. `/f` matches none of
// the protected matchers in src/proxy.ts (practice / platform / portal), which
// is the same way `/intake` stays open. Nothing here may accept a practice or
// patient id from the URL: everything is re-derived from the invitation row.
//
// Once patient accounts are on (#88), the forms are filled in the portal:
// this page sends there, to the Programare when the key names one. The QR the
// cabinet's tablet scans still carries this path; the tablet reads the key
// from it and never opens the page.

export const metadata = { title: "Formulare înainte de consultație" };
export const dynamic = "force-dynamic";

const UNAVAILABLE: Record<string, string> = {
  invalid:
    "Acest link nu este valid. Verificați că l-ați deschis întreg, din mesajul primit de la cabinet.",
  expired: "Acest link a expirat.",
  completed: "Formularele au fost deja completate.",
  revoked: "Acest link a fost anulat.",
  used: "Codul de la recepție a fost deja folosit. Cereți la recepție un cod nou.",
  unavailable: "Formularele nu se pot deschide acum. Reîncercați peste câteva minute.",
};

export default async function InvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (patientAccountsEnabled()) {
    const found = await lookupAccessKey(token);
    const appointment = "reason" in found ? null : found.appointment_ref;
    return <FormsMovedToPortal href={appointment ? `/portal/programari/${appointment}#formulare` : "/portal"} />;
  }
  // The front desk's 10-minute QR, opened on the patient's phone: the code is
  // spent and the phone continues on its own key, valid as long as the
  // invitation, so the patient can finish later (access-keys.ts).
  const own = await exchangeScreenKey(token);
  if (own) redirect(`/f/${own}`);
  const result = await resolveInvitation(token);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center p-6">
      {"reason" in result ? (
        <div className="grid gap-2">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Formulare indisponibile
          </h1>
          <p className="text-sm text-muted-foreground">
            {UNAVAILABLE[result.reason] ?? UNAVAILABLE.invalid} Vă rugăm să
            contactați cabinetul pentru asistență.
          </p>
        </div>
      ) : (
        <InvitationForms
          token={token}
          practiceName={result.practiceName}
          forChild={result.forChild}
          guardianDeclaration={result.guardianDeclaration}
          forms={result.assignments.map((a) => ({
            assignmentId: a.assignmentId,
            templateName: a.templateName,
            isConsent: a.isConsent,
            required: a.required,
            schema: a.schema,
          }))}
          inOffice={result.inOffice}
        />
      )}
    </main>
  );
}
