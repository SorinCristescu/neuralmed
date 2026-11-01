"use client";

import * as React from "react";
import { X } from "lucide-react";

import { Hint } from "@/components/ui/hint";
import { groupNotifications, type CenterItem } from "@/features/notifications/center";
import { relativeTimeRo } from "@/lib/time/relative";
import { cn } from "@/lib/utils";

// The grouped list behind the bell (7.14, #180), shared by the panel and the
// /notifications page. Urgent first, then Azi / Ieri / Mai devreme. Unread:
// an indigo mark and the title at full ink; read: the mark goes, the text
// steps back. Opening an item reads it.

export type NotificationListHandlers = {
  onOpen: (item: CenterItem) => void;
  onMarkRead: (item: CenterItem) => void;
  onDismiss?: (item: CenterItem) => void;
};

export function NotificationList({
  items,
  now,
  dense = false,
  ...handlers
}: { items: CenterItem[]; now: Date; dense?: boolean } & NotificationListHandlers) {
  const groups = groupNotifications(items, now);
  return (
    <div className="grid">
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`nm-notif-${g.key}`}>
          <h3
            id={`nm-notif-${g.key}`}
            className={cn(
              "sticky top-0 z-10 flex items-center gap-2 border-b border-border-muted bg-surface-card font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground",
              dense ? "px-4 py-1.5" : "px-5 py-2",
            )}
          >
            {g.key === "urgent" && <span aria-hidden className="size-1.5 bg-warning" />}
            {g.label}
            <span className="tabular-nums text-faint">{g.items.length}</span>
          </h3>
          <ul>
            {g.items.map((item) => (
              <Row key={item.id} item={item} now={now} dense={dense} urgent={g.key === "urgent"} {...handlers} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({
  item,
  now,
  dense,
  urgent,
  onOpen,
  onMarkRead,
  onDismiss,
}: { item: CenterItem; now: Date; dense: boolean; urgent: boolean } & NotificationListHandlers) {
  const unread = !item.read;
  return (
    <li
      className={cn(
        "group relative flex items-start gap-3 border-b border-border-muted last:border-b-0",
        urgent ? "bg-warning-soft" : "bg-card",
        dense ? "px-4 py-3" : "px-5 py-4",
      )}
    >
      {/* The mark is a control: it reads the item without leaving the page. */}
      <span className="flex h-5 w-3 shrink-0 items-center justify-center">
        {unread ? (
          <Hint text="Marchează ca citit" side="right">
            <button
              type="button"
              aria-label={`Marchează ca citit: ${item.title}`}
              onClick={() => onMarkRead(item)}
              className="relative flex size-3 items-center justify-center outline-none before:absolute before:-inset-2 before:content-[''] focus-visible:outline-1 focus-visible:outline-ring"
            >
              <span aria-hidden className="size-2 bg-primary transition-colors duration-150 ease-out group-hover:bg-primary-strong" />
            </button>
          </Hint>
        ) : null}
      </span>

      <button
        type="button"
        onClick={() => onOpen(item)}
        className="grid min-w-0 flex-1 gap-0.5 text-left outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span
            className={cn(
              "min-w-0 text-sm leading-5",
              unread ? "font-medium text-foreground" : "text-muted-foreground",
              "group-hover:text-primary",
            )}
          >
            <span className="sr-only">{unread ? "Necitit: " : ""}</span>
            {item.title}
          </span>
          <time
            dateTime={item.createdAt}
            className="shrink-0 font-mono text-[11px] tabular-nums text-faint"
          >
            {relativeTimeRo(new Date(item.createdAt), now)}
          </time>
        </span>
        {item.detail ? (
          <span className={cn("truncate text-xs", unread ? "text-muted-foreground" : "text-faint")}>{item.detail}</span>
        ) : null}
      </button>

      {item.dismissible && onDismiss ? (
        <Hint text="Închide sarcina fără altă acțiune" side="left">
          <button
            type="button"
            aria-label={`Închide: ${item.title}`}
            onClick={() => onDismiss(item)}
            className="-mr-1 flex size-6 shrink-0 items-center justify-center text-faint outline-none transition-colors duration-150 ease-out hover:bg-primary hover:text-white focus-visible:outline-1 focus-visible:outline-ring"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </Hint>
      ) : null}
    </li>
  );
}
