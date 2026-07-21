import { Skeleton } from "@/components/ui/skeleton";

// Portal skeleton (TASK-078, PRD § UI/UX Patient Portal: "Loading — list
// skeleton"): single-column, mobile-first.
export default function PortalLoading() {
  return (
    <main className="mx-auto grid w-full max-w-xl gap-4 p-6">
      <Skeleton className="h-8 w-48" />
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full" />
      ))}
    </main>
  );
}
