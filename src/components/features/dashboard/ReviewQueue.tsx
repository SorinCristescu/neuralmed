import Link from "next/link";

import type { ReviewQueueItem } from "@/features/scribe/server/queue";
import { deLinker, relativeTimeRo } from "@/lib/time/relative";

// Review queue (TASK-043, PRD § Dashboard / Review Queue). The physician's
// draft_ready visits as cards — patient, note type, draft-ready age — sorted
// oldest-first, each a link into the review surface. The count + bell is the
// minimal in-app draft-ready notification (FR-030). Empty-state copy follows
// the PRD state table.

function BellIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export function ReviewQueue({
  items,
  now,
}: {
  items: ReviewQueueItem[];
  now: Date;
}) {
  return (
    <section className="grid gap-4">
      <header className="flex items-center gap-2">
        <BellIcon className="h-4 w-4 text-muted-foreground" />
        <h1 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          {items.length === 0
            ? "Coada de revizuire"
            : `${items.length} ${deLinker(items.length)}${items.length === 1 ? "schiță de revizuit" : "schițe de revizuit"}`}
        </h1>
      </header>

      {items.length === 0 ? (
        <div className="grid gap-2 border border-dashed border-border-muted bg-surface-card p-8 text-center">
          <p className="text-sm text-foreground">Nicio schiță în așteptare.</p>
          <p className="text-sm text-muted-foreground">
            Schițele apar la aproximativ 2 minute după ce închideți o
            consultație.
          </p>
        </div>
      ) : (
        <ul className="grid gap-px bg-border-muted">
          {items.map((item) => (
            <li key={item.visitId}>
              <Link
                href={`/visits/${item.visitId}`}
                className="flex items-center justify-between gap-4 bg-card p-4 transition-colors hover:bg-surface-card focus-visible:bg-surface-card focus-visible:outline-none"
              >
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium text-foreground">
                    {item.patientName}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    {item.formName}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {relativeTimeRo(new Date(item.draftReadyAt), now)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
