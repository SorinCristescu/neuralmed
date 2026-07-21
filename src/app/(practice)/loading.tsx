import { Skeleton } from "@/components/ui/skeleton";

// Group-level loading fallback (TASK-078): a neutral page skeleton for
// routes without a bespoke one (settings, account, profile…).
export default function PracticeLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80" />
        <div className="grid gap-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    </main>
  );
}
