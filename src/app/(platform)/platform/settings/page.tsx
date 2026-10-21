import { StaffInvite } from "@/components/features/platform/StaffInvite";
import { listStaff } from "@/features/platform/server/staff";

export const metadata = { title: "Echipa platformei" };

// superAdmin-only surface: platform staff management. listStaff() itself
// enforces the super-admin gate; a non-superAdmin staffer who navigates here
// directly sees the notice rather than the team.
export default async function PlatformSettingsPage() {
  const result = await listStaff();

  if (!result.ok) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          {result.error.message}
        </p>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-4 p-8">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Echipa platformei ({result.data.length})
        </h1>
        <StaffInvite staff={result.data} />
      </div>
    </main>
  );
}
