"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";

import { getNotificationCount } from "@/features/notifications/server/actions";
import type { SoundPrefs } from "@/features/notifications/types";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { playChime } from "@/lib/chime";
import { deLinker } from "@/lib/time/relative";

// Header notification bell. Counts OPEN items — tasks waiting, drafts to
// review, the next patient — not "unread" ones: a badge that cleared because
// you glanced at a page would understate what is still outstanding.
//
// WHY THERE IS NO POLLING TIMER. Every count writes a row into
// audit.access_log, an append-only compliance log that the GDPR reports read
// from. A 30-second poll would add ~960 rows per user per shift of pure noise,
// burying genuine PHI-access evidence and costing storage forever. So the
// count refreshes only on moments that correlate with BOTH "the data may have
// changed" AND "the user is here": a full page load, a soft navigation (the
// moment right after resolving something), returning to the tab, and an
// explicit change event from the notifications page. A 30s minimum gap
// collapses the bursts where several of those fire at once.
//
// Worst case the badge is ≤30s stale in a tab nobody is touching — and
// high-priority items already have Web Push for exactly that case.

export const NOTIFICATIONS_CHANGED_EVENT = "nm:notifications-changed";

// Mirrors dispatchScribeRecording (assistant/wake/coordinator.ts) — the
// codebase's established way for one client island to tell another that
// something happened.
export function dispatchNotificationsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED_EVENT));
}

const MIN_GAP_MS = 30_000;

export function NotificationBell() {
  // null until the first count lands, so the server render and the first
  // client render agree on the muted, badge-less bell (the Clock rule — never
  // emit client-derived state during SSR).
  const [count, setCount] = React.useState<number | null>(null);
  const [sound, setSound] = React.useState<SoundPrefs | null>(null);
  const lastFetchRef = React.useRef(0);
  const pathname = usePathname();

  const refresh = React.useCallback((force = false) => {
    const at = Date.now();
    if (!force && at - lastFetchRef.current < MIN_GAP_MS) return;
    lastFetchRef.current = at;
    void getNotificationCount()
      .then((r) => {
        setCount(r.count);
        setSound(r.sound);
      })
      .catch(() => undefined);
  }, []);

  // Mount + every soft navigation. The bell lives in the layout, so this does
  // not remount on navigation — the pathname dependency is what re-runs it.
  React.useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  React.useEffect(() => {
    const onFocus = () => refresh();
    // The page knows it just changed the answer, so it skips the gap.
    const onChanged = () => refresh(true);
    window.addEventListener("focus", onFocus);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    };
  }, [refresh]);

  const n = count ?? 0;
  const active = n > 0;
  // One string for the tooltip and the accessible name, so a pointer user and
  // a screen-reader user are told the same thing.
  const label = active
    ? `Notificări — ${n} ${deLinker(n)}${n === 1 ? "element deschis" : "elemente deschise"}`
    : "Notificări — nimic în așteptare";

  // Audible reminder while something is still open (Profil → Notificări).
  //
  // It rides on the count this component ALREADY has — it never fetches. That
  // keeps the no-polling rule above intact: enabling sound must not quietly
  // turn the bell into a poller writing an audit row every few minutes. The
  // consequence is that this reminds you about work known to be open as of the
  // last refresh, which is exactly what a reminder is for.
  //
  // No chime on the leading edge: the effect re-runs on every navigation that
  // changes the count, and a chime there would fire on page loads rather than
  // on a schedule. The first one lands one full interval in.
  const soundEnabled = Boolean(sound?.enabled) && active;
  const intervalMinutes = sound?.intervalMinutes ?? 0;

  React.useEffect(() => {
    if (!soundEnabled || intervalMinutes <= 0) return;
    const id = setInterval(
      () => void playChime(),
      intervalMinutes * 60_000,
    );
    return () => clearInterval(id);
  }, [soundEnabled, intervalMinutes]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href="/notifications"
          // The label carries the number, so the badge itself is decorative.
          aria-label={label}
          className={`relative flex size-9 shrink-0 items-center justify-center transition-colors duration-150 ease-out ${
            active
              ? "text-primary"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Bell
            aria-hidden
            className={`size-5 origin-top ${
              active
                ? "animate-[bell-swing_6s_ease-in-out_infinite] motion-reduce:animate-none"
                : ""
            }`}
          />
          {active && (
            <span
              aria-hidden
              // Rounded, against the DS's flat rounded-none default: a count
              // badge reads as a pip, and the ring separates it from the bell.
              className="absolute right-0.5 top-0.5 min-w-4 rounded-full border border-background bg-primary px-1 text-center font-mono text-[10px] leading-4 text-white"
            >
              {n > 9 ? "9+" : n}
            </span>
          )}
        </Link>
      </TooltipTrigger>
      {/* Left: the bell sits at the far right of the top bar, so any other
          side would open past the edge of the window. */}
      <TooltipContent side="left" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
