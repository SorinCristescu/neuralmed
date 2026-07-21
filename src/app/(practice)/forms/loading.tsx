import { Skeleton } from "@/components/ui/skeleton";

// Forms list skeleton (TASK-078): grouped table rows with status chips.
export default function FormsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="grid gap-px border border-border-muted bg-border-muted">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex items-center justify-between bg-card p-4">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-5 w-20" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
