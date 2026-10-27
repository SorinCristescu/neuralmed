import { loadIntakeForm } from "@/features/intake/server/actions";
import { IntakeForm } from "@/components/features/intake/IntakeForm";
import { FormsMovedToPortal } from "@/components/features/portal/FormsMovedToPortal";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";

export const metadata = { title: "Chestionar pre-consultație" };
export const dynamic = "force-dynamic";

const CONTACT_COPY: Record<string, string> = {
  invalid: "Acest link nu este valid.",
  expired: "Acest link a expirat.",
  used: "Acest chestionar a fost deja completat.",
  rate_limited: "Prea multe încercări pentru acest chestionar.",
};

export default async function IntakePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  // Once patient accounts are on, the questionnaire is filled in the portal (#88).
  if (patientAccountsEnabled()) return <FormsMovedToPortal href="/portal" />;
  const result = await loadIntakeForm(token);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center p-6">
      {result.ok ? (
        <IntakeForm token={token} schema={result.schema} />
      ) : (
        <div className="grid gap-2">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Chestionar indisponibil
          </h1>
          <p className="text-sm text-muted-foreground">
            {CONTACT_COPY[result.reason] ?? CONTACT_COPY.invalid} Vă rugăm să
            contactați cabinetul pentru asistență.
          </p>
        </div>
      )}
    </main>
  );
}
