import { Skeleton } from "@/components/ui/skeleton";

// Notifications list skeleton (TASK-078).
export default function NotificationsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-px border border-border-muted bg-border-muted">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="bg-card p-4">
              <Skeleton className="h-4 w-72" />
              <Skeleton className="mt-2 h-3 w-24" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
