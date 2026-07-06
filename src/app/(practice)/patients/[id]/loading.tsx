import { Skeleton } from "@/components/ui/skeleton";

// Timeline skeleton (PRD § UI/UX — Patients: "Loading timeline skeleton").
export default function PatientLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-8 p-8">
        <div className="grid gap-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-20 w-full" />
        </div>
        <div className="grid gap-2">
          <Skeleton className="h-3 w-32" />
          <div className="grid gap-px border border-border-muted bg-border-muted">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="bg-card p-4">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="mt-2 h-3 w-24" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
