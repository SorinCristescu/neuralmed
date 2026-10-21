import { InvitationForms } from "@/components/features/onboarding/InvitationForms";
import { resolveInvitation } from "@/features/onboarding/server/invitation";

// The patient-facing form link (0075). Short path on purpose: it is typed by
// hand off a phone screen often enough that /formulare/<64 chars> is worse.
//
// Unauthenticated by design — the token is the credential. `/f` matches none of
// the protected matchers in src/proxy.ts (practice / platform / portal), which
// is the same way `/intake` stays open. Nothing here may accept a practice or
// patient id from the URL: everything is re-derived from the invitation row.

export const metadata = { title: "Formulare înainte de consultație" };
export const dynamic = "force-dynamic";

const UNAVAILABLE: Record<string, string> = {
  invalid:
    "Acest link nu mai este valid. Dacă ați primit între timp un mesaj mai nou, folosiți linkul din el.",
  expired: "Acest link a expirat.",
  completed: "Formularele au fost deja completate.",
  revoked: "Acest link a fost anulat.",
};

export default async function InvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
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
