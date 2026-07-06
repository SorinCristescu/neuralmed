import { Skeleton } from "@/components/ui/skeleton";

export default function PatientsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <div className="flex items-center justify-between gap-4">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-8 w-32" />
        </div>
        <Skeleton className="h-10 w-full" />
        <div className="grid gap-px border border-border-muted bg-border-muted">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="bg-card p-4">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="mt-2 h-3 w-28" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
