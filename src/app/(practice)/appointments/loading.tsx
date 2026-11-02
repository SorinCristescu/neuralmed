import { Skeleton } from "@/components/ui/skeleton";

// Calendar skeleton (TASK-078, PRD § UI/UX Schedule: "Loading — grid
// skeleton"). Mirrors the real calendar's geometry rather than approximating
// it: the same card frame and header padding as CalendarHeader, the same
// w-18 gutter + grid-cols-7 day columns as CalendarWeekView, and the same
// 736px scrollport with 96px hour rows (HOUR_PX) — so the grid does not
// resize or jump when the appointments land.
const HOUR_PX = 96;
// 736 / 96 ≈ 7.7 visible rows; the extra ones are clipped by the scrollport,
// exactly as the real view clips its later hours.
const HOUR_ROWS = Array.from({ length: 9 }, (_, i) => i);
const DAY_COLUMNS = Array.from({ length: 7 }, (_, i) => i);

export default function AppointmentsLoading() {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-1 flex-col gap-4 p-4 lg:p-6">
        <div className="overflow-hidden border bg-background">
          <div className="@container border-b">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 @min-[72rem]:gap-x-3 @min-[96rem]:gap-x-4">
              <div className="order-1 flex items-center gap-3">
                <Skeleton className="size-14 rounded-none" />
                <div className="space-y-1.5">
                  <Skeleton className="h-6 w-44" />
                  <Skeleton className="h-5 w-52" />
                </div>
              </div>

              <div className="order-3 flex w-full items-center gap-1.5 @min-[40rem]:justify-end @min-[72rem]:order-2 @min-[72rem]:ml-auto @min-[72rem]:w-auto">
                {/* the five view-switcher icon buttons, as one strip */}
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-8 w-44" />
                <Skeleton className="size-8" />
              </div>

              <div className="order-2 ml-auto flex gap-2 @min-[72rem]:order-3 @min-[72rem]:ml-0">
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-8 w-40" />
              </div>
            </div>
          </div>

          <div className="max-sm:hidden flex border-b">
            <div className="w-18" />
            <div className="grid flex-1 grid-cols-7 divide-x border-l">
              {DAY_COLUMNS.map((d) => (
                <div key={d} className="flex justify-center py-2">
                  <Skeleton className="h-4 w-14" />
                </div>
              ))}
            </div>
          </div>

          <div className="h-[736px] overflow-hidden">
            <div className="flex">
              <div className="w-18 shrink-0">
                {HOUR_ROWS.map((h) => (
                  <div key={h} className="relative" style={{ height: HOUR_PX }}>
                    <div className="absolute -top-3 right-2 flex h-6 items-center">
                      <Skeleton className="h-3 w-10" />
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid flex-1 grid-cols-7 divide-x border-l">
                {DAY_COLUMNS.map((d) => (
                  <div key={d}>
                    {HOUR_ROWS.map((h) => (
                      <div
                        key={h}
                        className="border-b border-border-muted"
                        style={{ height: HOUR_PX }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
