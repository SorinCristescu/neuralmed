import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";

import { Wizard } from "@/components/features/onboarding/Wizard";
import { listTemplates } from "@/features/forms/server/actions";
import { getOnboarding } from "@/features/onboarding/server/actions";

export const metadata = { title: "Configurare cabinet" };

// Onboarding wizard page (TASK-025, FR-001). Full-screen, outside the
// (practice) shell — the wizard IS the app until the practice is active.
// Resumable: the stored onboarding_state decides which step renders.
export default async function OnboardingPage() {
  const { isAuthenticated, orgId, redirectToSignIn } = await auth();
  if (!isAuthenticated) return redirectToSignIn();
  if (!orgId) redirect("/dashboard"); // cabinet selection/creation first

  const [result, templatesResult] = await Promise.all([
    getOnboarding(),
    listTemplates({ kind: "clinical_note" }),
  ]);
  if (!result.ok) redirect("/dashboard");

  const clinicalTemplates = templatesResult.ok
    ? templatesResult.data.templates.map((t) => ({
        id: t.id,
        name: t.name,
        status: t.status,
        currentVersion: t.currentVersion,
        draftError: t.draftError,
      }))
    : [];

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto p-8 pt-12">
      <Wizard
        initialState={result.data.state}
        practice={result.data.practice}
        team={result.data.team}
        physicianCount={result.data.physicianCount}
        clinicalTemplates={clinicalTemplates}
      />
    </main>
  );
}
