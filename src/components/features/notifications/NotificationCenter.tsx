"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  dismissNotification,
  type NotificationItem,
} from "@/features/notifications/server/actions";
import { dispatchNotificationsChanged } from "@/components/features/nav/NotificationBell";
import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { relativeTimeRo } from "@/lib/time/relative";
import { notify } from "@/lib/toast";

// Notification center (TASK-063). Renders the role-shaped notifications from
// getNotifications, high-priority first; task-backed items can be dismissed.
// Which types appear here is per-member (Profil → Notificări), where the Web
// Push device toggle also now lives — enrolling a browser is a setting, not a
// notification.

function Row({ item, now }: { item: NotificationItem; now: Date }) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const high = item.priority === "high";

  const dismiss = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setPending(true);
    const res = await dismissNotification({ taskId: item.id });
    if (res.ok) {
      router.refresh();
      // The header bell is a sibling island with its own count — tell it, so
      // the badge drops immediately instead of waiting for a navigation.
      dispatchNotificationsChanged();
    } else {
      setPending(false);
      notify.error("Notificarea nu a putut fi închisă.");
    }
  };

  return (
    <li
      className={`flex items-start justify-between gap-3 p-4 ${
        high ? "border-l-2 border-warning bg-warning/10" : "bg-card"
      }`}
    >
      <Hint text="Deschide pagina unde se rezolvă" align="start">
        <Link href={item.href} className="grid flex-1 gap-0.5">
          <span className="text-sm font-medium text-foreground">{item.title}</span>
          {item.detail ? (
            <span className="text-xs text-muted-foreground">{item.detail}</span>
          ) : null}
          <span className="font-mono text-[11px] tabular-nums text-faint">
            {relativeTimeRo(new Date(item.createdAt), now)}
          </span>
        </Link>
      </Hint>
      {item.dismissible ? (
        <NMButton
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={dismiss}
          hint="Închide sarcina fără altă acțiune; dispare și din clopoțel"
          hintSide="left"
        >
          Închide
        </NMButton>
      ) : null}
    </li>
  );
}

export function NotificationCenter({
  items,
}: {
  items: NotificationItem[];
}) {
  // Stable "now" for relative times across the list (avoids per-row drift).
  const now = React.useMemo(() => new Date(), []);
  return (
    <div className="grid gap-4">
      <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
        {items.length === 0
          ? "Nicio notificare"
          : `${items.length} ${items.length === 1 ? "notificare" : "notificări"}`}
      </p>
      {items.length === 0 ? (
        <p className="text-sm text-faint">Sunteți la zi — nimic de revizuit.</p>
      ) : (
        <ul className="grid gap-px overflow-hidden border border-border-muted bg-border-muted">
          {items.map((item) => (
            <Row key={item.id} item={item} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}
