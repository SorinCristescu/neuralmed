"use client";

import * as React from "react";

import {
  dismissNotification,
  getNotifications,
  markNotificationsRead,
  type NotificationItem,
} from "@/features/notifications/server/actions";
import { dispatchNotificationsChanged } from "@/components/features/notifications/events";
import { unreadCount } from "@/features/notifications/center";
import { notify } from "@/lib/toast";

// The panel's and the page's state (#180): items, read marks applied
// optimistically, and the bell told after every change so its number drops
// at once.
export function useNotificationCenter(initial: NotificationItem[] | null = null) {
  const [items, setItems] = React.useState<NotificationItem[] | null>(initial);
  const [error, setError] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const r = await getNotifications();
      setItems(r.items);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const markRead = React.useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const wanted = new Set(ids);
    setItems((prev) => prev?.map((i) => (wanted.has(i.id) ? { ...i, read: true } : i)) ?? prev);
    const r = await markNotificationsRead({ ids }).catch(() => ({ ok: false }));
    if (!r.ok) {
      setItems((prev) => prev?.map((i) => (wanted.has(i.id) ? { ...i, read: false } : i)) ?? prev);
      notify.error("Notificările nu au putut fi marcate ca citite.");
      return;
    }
    dispatchNotificationsChanged();
  }, []);

  const dismiss = React.useCallback(async (item: NotificationItem) => {
    const r = await dismissNotification({ taskId: item.id }).catch(() => ({ ok: false }));
    if (!r.ok) {
      notify.error("Notificarea nu a putut fi închisă.");
      return;
    }
    setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? prev);
    dispatchNotificationsChanged();
  }, []);

  const unread = items ? unreadCount(items) : 0;
  const unreadIds = items?.filter((i) => !i.read).map((i) => i.id) ?? [];

  return { items, loading, error, load, markRead, dismiss, unread, unreadIds };
}
