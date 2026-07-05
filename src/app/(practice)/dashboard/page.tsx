export const metadata = { title: "Dashboard" };

// Placeholder until TASK-014 (app shell). Auth protection for the whole
// (practice) group arrives with Clerk middleware in TASK-003.
export default function DashboardPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center p-8">
      <p className="text-neutral-500">Practice dashboard — coming in Phase 0.</p>
    </main>
  );
}
