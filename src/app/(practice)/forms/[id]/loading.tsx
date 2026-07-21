import { Skeleton } from "@/components/ui/skeleton";

// Builder editor skeleton (TASK-078, PRD § UI/UX Form Builder: "Loading —
// editor skeleton"): palette · canvas · property panel.
export default function FormEditorLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="grid gap-6 lg:grid-cols-[220px_1fr_280px]">
          <Skeleton className="h-96 w-full" />
          <div className="grid content-start gap-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    </main>
  );
}
