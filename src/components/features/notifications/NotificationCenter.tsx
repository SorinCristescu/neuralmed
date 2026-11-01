"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NotificationList } from "@/components/features/notifications/NotificationList";
import { useNotificationCenter } from "@/components/features/notifications/useNotificationCenter";
import { NMButton } from "@/components/nm/button";
import type { NotificationItem } from "@/features/notifications/server/actions";

// The full notification center (/notifications): the bell's panel at page
// size (#180). Which types appear is per member (Profil → Notificări).
export function NotificationCenter({ items: initial }: { items: NotificationItem[] }) {
  const router = useRouter();
  const center = useNotificationCenter(initial);
  // Stable "now" for relative times across the list (avoids per-row drift).
  const now = React.useMemo(() => new Date(), []);
  const items = center.items ?? [];
  const count = center.unreadIds.length;

  const open = (item: NotificationItem) => {
    if (!item.read) void center.markRead([item.id]);
    router.push(item.href);
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground" role="status">
          {items.length === 0
            ? "Nicio notificare"
            : `${items.length} ${items.length === 1 ? "notificare" : "notificări"}${count > 0 ? ` · ${count} ${count === 1 ? "necitită" : "necitite"}` : ""}`}
        </p>
        <NMButton
          variant="ghost"
          size="sm"
          disabled={count === 0}
          disabledHint="Toate sunt citite"
          onClick={() => void center.markRead(center.unreadIds)}
        >
          Marchează toate ca citite
        </NMButton>
      </div>
      {items.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Sunteți la zi. Nimic nou.
        </p>
      ) : (
        <div className="overflow-hidden border border-border-muted">
          <NotificationList
            items={items}
            now={now}
            onOpen={open}
            onMarkRead={(i) => void center.markRead([i.id])}
            onDismiss={(i) => void center.dismiss(i)}
          />
        </div>
      )}
    </div>
  );
}
