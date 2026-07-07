"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { manualNote } from "@/features/scribe/server/actions";
import {
  syncAllPendingManualNotes,
  type SyncResult,
} from "@/lib/capture/offlineDrafts";
import { notify } from "@/lib/toast";

// Global reconnect sweep (TASK-044, FR-015). Mounted once in the practice
// shell so EVERY queued offline manual note replays on the next load and on
// reconnect — wherever the physician is. Without this a note filled offline
// would only sync if they happened to reopen that exact visit page.
export function OfflineManualNoteSync() {
  const router = useRouter();
  const running = React.useRef(false);

  const sweep = React.useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const { synced, rejected } = await syncAllPendingManualNotes(
        async (visitId, fields): Promise<SyncResult> => {
          try {
            const r = await manualNote({ visitId, fields });
            return r.ok
              ? { ok: true }
              : { ok: false, permanent: true, message: r.error.message };
          } catch {
            return { ok: false, permanent: false, message: "offline" };
          }
        },
      );
      if (synced.length > 0) {
        notify.success(
          synced.length === 1
            ? "O notă manuală salvată offline a fost sincronizată."
            : `${synced.length} note manuale salvate offline au fost sincronizate.`,
        );
        router.refresh();
      }
      for (const r of rejected) {
        notify.error(`O notă manuală nu a putut fi salvată: ${r.message}`);
      }
    } finally {
      running.current = false;
    }
  }, [router]);

  React.useEffect(() => {
    if (navigator.onLine) void sweep();
    const onOnline = () => void sweep();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [sweep]);

  return null;
}
