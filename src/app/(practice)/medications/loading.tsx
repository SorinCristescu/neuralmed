import { Skeleton } from "@/components/ui/skeleton";

// Medicines reference skeleton (TASK-078): search bar + result table.
export default function MedicationsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-10 w-full max-w-xl" />
        <div className="grid gap-px border border-border-muted bg-border-muted">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex items-center justify-between bg-card p-3">
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
