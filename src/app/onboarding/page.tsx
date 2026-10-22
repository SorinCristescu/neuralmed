import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";

import { Wizard } from "@/components/features/onboarding/Wizard";
import {
  confirmOnboardingBilling,
  getBillingSnapshot,
} from "@/features/billing/server/actions";
import { getOnboarding } from "@/features/onboarding/server/actions";
import { getOperational } from "@/features/onboarding/server/operational";

export const metadata = { title: "Configurare cabinet" };

// Onboarding wizard page (TASK-025, FR-001). Full-screen, outside the
// (practice) shell — the wizard IS the app until the practice is active
// ((practice)/layout.tsx sends inactive practices here). Resumable: the
// stored onboarding_state decides which step renders.
//
// The last step returns from Stripe as /onboarding?session_id=cs_…: the
// card is confirmed here, on the server, before rendering
// (docs/plans/stripe-onboarding.md).
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { isAuthenticated, orgId, redirectToSignIn } = await auth();
  if (!isAuthenticated) return redirectToSignIn();
  if (!orgId) redirect("/dashboard"); // cabinet selection/creation first

  const { session_id: sessionId } = await searchParams;
  let billingError: string | null = null;
  if (typeof sessionId === "string") {
    const confirmed = await confirmOnboardingBilling({ sessionId });
    // Success: reload without the session id, now on the active screen.
    if (confirmed.ok) redirect("/onboarding");
    billingError = confirmed.error;
  }

  const [result, operationalResult, billing] = await Promise.all([
    getOnboarding(),
    getOperational(),
    getBillingSnapshot(),
  ]);
  if (!result.ok) redirect("/dashboard");

  // Only an admin configures the cabinet; colleagues who joined early wait.
  if (!result.data.self.isAdmin) {
    if (result.data.state === "active") redirect("/dashboard");
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto p-8 pt-12">
        <div className="grid max-w-md gap-4">
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Configurarea cabinetului
          </h1>
          <p className="border border-border-muted p-4 font-mono text-sm text-muted-foreground">
            Cabinetul este în curs de configurare de către administrator.
            Reveniți după ce acesta finalizează pașii.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto p-8 pt-12">
      <Wizard
        initialState={result.data.state}
        practice={result.data.practice}
        team={result.data.team}
        physicianCount={result.data.physicianCount}
        operational={operationalResult.ok ? operationalResult.data : null}
        billing={
          billing
            ? {
                tiers: billing.tiers,
                additionalSeats: billing.additionalSeats,
                configured: billing.configured,
                error: billingError,
              }
            : null
        }
      />
    </main>
  );
}
