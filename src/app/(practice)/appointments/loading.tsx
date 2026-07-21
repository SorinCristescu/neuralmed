import { Skeleton } from "@/components/ui/skeleton";

// Calendar skeleton (TASK-078, PRD § UI/UX Schedule: "Loading — grid
// skeleton"): toolbar + a week grid.
export default function AppointmentsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="grid grid-cols-5 gap-px border border-border-muted bg-border-muted">
          {Array.from({ length: 20 }, (_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-none bg-card" />
          ))}
        </div>
      </div>
    </main>
  );
}
