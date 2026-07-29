import { Skeleton } from "@/components/ui/skeleton";

// Patient record skeleton. Mirrors the real page's geometry — the identity
// row, the tab row with the visit action at its right end, and the Fișa
// medicală panel the record opens on — so nothing shifts when data lands.
const DEMOGRAPHICS = [
  { label: "w-14", value: "w-28" }, // Telefon
  { label: "w-10", value: "w-44" }, // Email
  { label: "w-24", value: "w-24" }, // Data nașterii
  { label: "w-8", value: "w-28" }, // CNP
];
const TABS = ["w-24", "w-16", "w-24", "w-28", "w-28"];

export default function PatientLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <div className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-3">
          <Skeleton className="h-8 w-48" />
          {DEMOGRAPHICS.map((f, i) => (
            <div key={i} className="grid gap-1.5">
              <Skeleton className={`h-3 ${f.label}`} />
              <Skeleton className={`h-4 ${f.value}`} />
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-6 border-b border-border-muted">
              {TABS.map((w, i) => (
                <div key={i} className="py-3">
                  <Skeleton className={`h-3 ${w}`} />
                </div>
              ))}
            </div>
            <Skeleton className="h-9 w-44" />
          </div>

          {/* The record opens on Fișa medicală: dated entries with a
              headline and diagnosis lines. */}
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="grid gap-1.5 bg-card p-4">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-4 w-80" />
                <Skeleton className="h-3 w-64" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
