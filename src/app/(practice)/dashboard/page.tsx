import { auth, currentUser } from "@clerk/nextjs/server";

import { OrgOnboarding } from "./org-onboarding";

export const metadata = { title: "Dashboard" };

// Minimal placeholder until TASK-014's successor (the real Azi view). The
// cabinet switcher and profile entry live in the sidebar now — no header.
export default async function DashboardPage() {
  const { orgId } = await auth();
  const user = await currentUser();

  if (!orgId) {
    return <OrgOnboarding />;
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-2 p-8">
      <p className="text-neutral-500">
        Bun venit, {user?.firstName ?? "doctor"} — cabinetul este configurat.
      </p>
      <p className="text-sm text-neutral-400">
        Panoul de lucru sosește odată cu următoarele faze. Invitați colegi din
        pagina Cont cabinet.
      </p>
    </main>
  );
}
