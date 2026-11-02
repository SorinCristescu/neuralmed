import { DayList, DayListHeader, DayRow, DaySection } from "@/components/features/dashboard/DayList";
import type { SortDir } from "@/components/features/dashboard/day-sort";
import type { ReviewQueueItem } from "@/features/scribe/server/queue";
import { formatAppTime } from "@/lib/datetime";
import { deLinker, relativeTimeRo } from "@/lib/time/relative";

// Review queue (TASK-043, PRD § Dashboard / Review Queue). The physician's
// draft_ready visits, each a link into the review surface, in the same row as
// today's appointments (#170): the hour the draft was ready (dd.MM for an
// older one), patient, note type and how long it has waited, and a „Schiță”
// badge that reads „Vezi schița” on hover. Oldest first by default — the one
// that has waited longest; the header flips the order. The count is the
// minimal in-app draft-ready notification (FR-030). Empty-state copy follows
// the PRD state table.

export function ReviewQueue({
  items,
  now,
  sort = "asc",
  sortHref,
}: {
  items: ReviewQueueItem[];
  now: Date;
  /** The order `items` arrive in (the page sorts them). */
  sort?: SortDir;
  sortHref?: string;
}) {
  const today = formatAppTime(now, "yyyy-MM-dd");
  return (
    <DaySection
      header={
        <DayListHeader
          title={
            items.length === 0
              ? "Schițe de revizuit"
              : `${items.length} ${deLinker(items.length)}${items.length === 1 ? "schiță de revizuit" : "schițe de revizuit"}`
          }
          sort={items.length > 1 ? sort : undefined}
          sortHref={sortHref}
        />
      }
    >

      {items.length === 0 ? (
        <div className="grid gap-2 border border-dashed border-border-muted bg-surface-card p-8 text-center">
          <p className="text-sm text-foreground">Nicio schiță în așteptare.</p>
          <p className="text-sm text-muted-foreground">
            Schițele apar la aproximativ 2 minute după ce închideți o
            consultație.
          </p>
        </div>
      ) : (
        <DayList>
          {items.map((item) => (
            <DayRow
              key={item.visitId}
              href={`/visits/${item.visitId}`}
              lead={
                formatAppTime(item.draftReadyAt, "yyyy-MM-dd") === today
                  ? formatAppTime(item.draftReadyAt, "HH:mm")
                  : formatAppTime(item.draftReadyAt, "dd.MM")
              }
              title={item.patientName}
              meta={item.formName}
              // How long it has waited, on a third line in the style of an
              // appointment's forms line, so both lists' rows are as tall.
              extra={
                <span className="mt-1 inline-flex items-center font-mono text-xs uppercase tracking-[0.04em] text-faint group-hover:text-white/80 group-focus-visible:text-white/80">
                  {relativeTimeRo(new Date(item.draftReadyAt), now)}
                </span>
              }
              badge="Schiță"
              hoverLabel="Vezi schița"
              hint="Verificați schița scrisă de scrib, corectați-o și confirmați nota"
            />
          ))}
        </DayList>
      )}
    </DaySection>
  );
}
