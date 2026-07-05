import { auth, currentUser } from "@clerk/nextjs/server";
import { OrganizationList, OrganizationSwitcher, UserButton } from "@clerk/nextjs";

export const metadata = { title: "Dashboard" };

// Minimal auth-aware placeholder until TASK-014 (app shell). A signed-in
// member without an ACTIVE organization picks an existing practice or
// creates one (multi-practice members possible per PRD § Auth flow); the
// creator becomes the owner-physician.
export default async function DashboardPage() {
  const { orgId } = await auth();
  const user = await currentUser();

  if (!orgId) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-6 p-8">
        <p className="text-sm text-muted-foreground">
          Alegeți sau creați cabinetul pentru a continua.
        </p>
        <OrganizationList
          hidePersonal
          afterSelectOrganizationUrl="/dashboard"
          afterCreateOrganizationUrl="/dashboard"
        />
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col p-8">
      <header className="flex items-center justify-between border-b pb-4">
        <OrganizationSwitcher afterSelectOrganizationUrl="/dashboard" />
        <UserButton />
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-2">
        <p className="text-neutral-500">
          Bun venit, {user?.firstName ?? "doctor"} — cabinetul este configurat.
        </p>
        <p className="text-sm text-neutral-400">
          Panoul de lucru sosește în Faza 0 (TASK-014). Invitați colegi din
          meniul cabinetului de mai sus.
        </p>
      </div>
    </main>
  );
}
