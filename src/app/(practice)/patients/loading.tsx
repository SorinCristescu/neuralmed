import { Skeleton } from "@/components/ui/skeleton";

// Mirrors PatientsView's geometry — same outer flex/scroll frame, same table
// markup and cell padding — so the list does not jump or resize when the real
// rows land. Column widths come from the same auto table layout; only the cell
// contents are placeholders.
const COLUMN_WIDTHS = ["w-20", "w-24", "w-28", "w-44", "w-24", "w-28"];

export default function PatientsLoading() {
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col p-8">
        <div className="flex h-full min-h-0 flex-col gap-6">
          <div className="shrink-0 space-y-6">
            <Skeleton className="h-8 w-40" />
            <div className="flex items-center gap-3">
              <Skeleton className="h-11 flex-1" />
              <Skeleton className="h-11 w-40" />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden border border-border-muted bg-card">
            <table className="w-full text-left font-mono text-sm">
              <thead>
                <tr>
                  {COLUMN_WIDTHS.map((w, i) => (
                    <th
                      key={i}
                      className="border-b border-border-muted px-3 py-2"
                    >
                      <Skeleton className={`h-3 ${w}`} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 16 }, (_, r) => (
                  <tr
                    key={r}
                    className="border-b border-border-muted last:border-0"
                  >
                    {COLUMN_WIDTHS.map((w, i) => (
                      <td key={i} className="px-3 py-2">
                        <Skeleton className={`h-4 ${w}`} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      </div>
    </main>
  );
}
