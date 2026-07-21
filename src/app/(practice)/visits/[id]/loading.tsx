import { Skeleton } from "@/components/ui/skeleton";

// Visit surface skeleton (TASK-078): header + a two-pane hint for the
// review layout (the widest state this route renders).
export default function VisitLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-6xl gap-8 p-8">
        <div className="grid gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="grid content-start gap-3">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    </main>
  );
}
