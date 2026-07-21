import { Skeleton } from "@/components/ui/skeleton";

// Reports skeleton (TASK-078, PRD § UI/UX Reports: "Loading — table
// skeleton"): section headings with report cards.
export default function ReportsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-8 p-8">
        <Skeleton className="h-8 w-40" />
        {Array.from({ length: 3 }, (_, section) => (
          <div key={section} className="grid gap-3">
            <Skeleton className="h-4 w-32" />
            <div className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
