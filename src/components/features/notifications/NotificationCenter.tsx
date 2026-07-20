"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  dismissNotification,
  getPushPublicKey,
  subscribeToPush,
  unsubscribeFromPush,
  type NotificationItem,
} from "@/features/notifications/server/actions";
import { NMButton } from "@/components/nm/button";
import { relativeTimeRo } from "@/lib/time/relative";
import { notify } from "@/lib/toast";

// Notification center (TASK-063). Renders the role-shaped notifications from
// getNotifications, high-priority first; task-backed items can be dismissed.
// The Web Push toggle subscribes the current device for high-priority nudges
// (content-minimal) — hidden when push isn't configured or unsupported.

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function PushToggle() {
  const [state, setState] = React.useState<
    "loading" | "unsupported" | "unavailable" | "on" | "off"
  >("loading");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void (async () => {
      if (
        typeof window === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        if (live) setState("unsupported");
        return;
      }
      const { key } = await getPushPublicKey();
      if (!live) return;
      if (!key) {
        setState("unavailable"); // push not configured server-side
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (live) setState(sub ? "on" : "off");
    })();
    return () => {
      live = false;
    };
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const { key } = await getPushPublicKey();
      if (!key) return;
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        notify.error("Permisiunea pentru notificări a fost refuzată.");
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
      const json = sub.toJSON();
      const res = await subscribeToPush({
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      if (res.ok) {
        setState("on");
        notify.success("Notificările sunt active pe acest dispozitiv.");
      }
    } catch {
      notify.error("Notificările nu au putut fi activate.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribeFromPush({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading" || state === "unsupported" || state === "unavailable") {
    return null;
  }
  return (
    <NMButton
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={state === "on" ? disable : enable}
    >
      {state === "on"
        ? "Dezactivează notificările push"
        : "Activează notificările push"}
    </NMButton>
  );
}

function Row({ item, now }: { item: NotificationItem; now: Date }) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const high = item.priority === "high";

  const dismiss = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setPending(true);
    const res = await dismissNotification({ taskId: item.id });
    if (res.ok) router.refresh();
    else {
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
      <Link href={item.href} className="grid flex-1 gap-0.5">
        <span className="text-sm font-medium text-foreground">{item.title}</span>
        {item.detail ? (
          <span className="text-xs text-muted-foreground">{item.detail}</span>
        ) : null}
        <span className="font-mono text-[11px] tabular-nums text-faint">
          {relativeTimeRo(new Date(item.createdAt), now)}
        </span>
      </Link>
      {item.dismissible ? (
        <NMButton variant="ghost" size="sm" disabled={pending} onClick={dismiss}>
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
      <div className="flex items-center justify-between">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
          {items.length === 0
            ? "Nicio notificare"
            : `${items.length} ${items.length === 1 ? "notificare" : "notificări"}`}
        </p>
        <PushToggle />
      </div>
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
