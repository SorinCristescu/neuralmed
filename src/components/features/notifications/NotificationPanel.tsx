"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { NotificationList } from "@/components/features/notifications/NotificationList";
import { useNotificationCenter } from "@/components/features/notifications/useNotificationCenter";
import type { NotificationItem } from "@/features/notifications/server/actions";

// The bell's panel (7.14, #180). Loads when it opens — one audited read per
// look, never a poll (see NotificationBell). Opening an item reads it and
// goes where the work is.
export function NotificationPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const center = useNotificationCenter();
  const { load } = center;
  const now = React.useMemo(() => new Date(), []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const open = (item: NotificationItem) => {
    if (!item.read) void center.markRead([item.id]);
    onClose();
    router.push(item.href);
  };

  const count = center.unreadIds.length;

  return (
    <div className="flex max-h-[min(36rem,calc(100dvh-5rem))] flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="font-sans text-base font-semibold tracking-tight">
          Notificări
          {count > 0 && (
            <span className="ml-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary tabular-nums">
              {count} {count === 1 ? "necitită" : "necitite"}
            </span>
          )}
        </h2>
        <button
          type="button"
          disabled={count === 0}
          onClick={() => void center.markRead(center.unreadIds)}
          className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-foreground underline-offset-4 outline-none transition-colors duration-150 ease-out hover:text-primary hover:underline focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:text-faint"
        >
          Marchează toate ca citite
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-busy={center.loading}>
        {center.error ? (
          <div className="grid justify-items-start gap-3 p-4">
            <p className="text-sm text-foreground">Notificările nu s-au putut încărca.</p>
            <button
              type="button"
              onClick={() => void load()}
              className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-primary underline-offset-4 hover:underline"
            >
              Reîncercați
            </button>
          </div>
        ) : center.items === null ? (
          <ul aria-label="Se încarcă notificările" className="grid">
            {[0, 1, 2].map((i) => (
              <li key={i} className="grid gap-2 border-b border-border-muted px-4 py-3 last:border-b-0">
                <span className="h-3.5 w-3/4 animate-pulse bg-surface-card motion-reduce:animate-none" />
                <span className="h-3 w-1/2 animate-pulse bg-surface-card motion-reduce:animate-none" />
              </li>
            ))}
          </ul>
        ) : center.items.length === 0 ? (
          <p className="m-4 border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
            Sunteți la zi. Nimic nou.
          </p>
        ) : (
          <NotificationList
            dense
            items={center.items}
            now={now}
            onOpen={open}
            onMarkRead={(i) => void center.markRead([i.id])}
            onDismiss={(i) => void center.dismiss(i)}
          />
        )}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
        <Link
          href="/notifications"
          onClick={onClose}
          className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-foreground underline-offset-4 outline-none hover:text-primary hover:underline focus-visible:outline-1 focus-visible:outline-ring"
        >
          Toate notificările
        </Link>
        <Link
          href="/profile?tab=notificari"
          onClick={onClose}
          className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground underline-offset-4 outline-none hover:text-primary hover:underline focus-visible:outline-1 focus-visible:outline-ring"
        >
          Setări
        </Link>
      </footer>
    </div>
  );
}
