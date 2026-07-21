import { Skeleton } from "@/components/ui/skeleton";

// Dashboard skeleton (TASK-078, PRD § UI/UX Dashboard: "Loading — card
// skeletons"): queue cards in the main column, schedule + tasks stubs in
// the right rail.
export default function DashboardLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-8 p-8 lg:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-4">
          <Skeleton className="h-6 w-64" />
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
        <div className="grid content-start gap-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    </main>
  );
}
