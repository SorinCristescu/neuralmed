"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { dispatchNotificationsChanged } from "@/components/features/notifications/events";
import { LIVE_LABEL, waitedMinutes } from "@/features/telemedicine/live";
import type { LiveItem } from "@/features/telemedicine/server/live";
import { getTeleconsultLive } from "@/features/telemedicine/server/live-actions";
import { playChime } from "@/lib/chime";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The live state of today's Teleconsultații, for the whole practice shell
// (#253, 5.4b). One poll for everyone: Azi's rows, the calendar's dialog,
// and — for the doctor, from any page — one chime, a toast and the bell
// when their patient comes into the waiting room (Q-C2). The Recepție sees
// the state only (Q-D3). Asks every 15 s while a call window is open, once a
// minute otherwise, never while the tab is hidden.

type Live = { items: Map<string, LiveItem>; now: Date };

const LiveContext = React.createContext<Live | null>(null);

/** Announced once per waiting patient, also across reloads of the same tab. */
const ANNOUNCED_KEY = "nm_tele_announced";

function announced(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(ANNOUNCED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function TeleconsultLiveProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [live, setLive] = React.useState<Live>({ items: new Map(), now: new Date() });

  React.useEffect(() => {
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      if (document.visibilityState !== "visible") {
        timer = window.setTimeout(tick, 5_000);
        return;
      }
      const r = await getTeleconsultLive().catch(() => null);
      if (stopped) return;
      if (r && !r.enabled) return; // telemedicine off: stop asking
      if (r?.enabled) {
        setLive({ items: new Map(r.items.map((i) => [i.appointmentId, i])), now: new Date() });
        announce(r.items);
      }
      timer = window.setTimeout(tick, r?.enabled ? r.pollMs : 60_000);
    };
    const announce = (items: LiveItem[]) => {
      const seen = announced();
      const fresh = items.filter((i) => i.mine && i.state === "waiting" && !seen.has(i.appointmentId));
      if (fresh.length === 0) return;
      for (const i of fresh) seen.add(i.appointmentId);
      sessionStorage.setItem(ANNOUNCED_KEY, JSON.stringify([...seen].slice(-50)));
      void playChime();
      dispatchNotificationsChanged();
      for (const i of fresh) {
        notify.action(`Pacientul de la ${formatAppTime(new Date(i.startsAt), "HH:mm")} vă așteaptă la teleconsultație.`, {
          label: "Intră în apel",
          onClick: () => router.push(callHref(i)),
        }, waitingToastId(i.appointmentId));
      }
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [router]);

  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>;
}

/** The «vă așteaptă» toast of one Teleconsultație: the call panel closes it on entry. */
export function waitingToastId(appointmentId: string): string {
  return `tele-waiting:${appointmentId}`;
}

export function callHref(i: Pick<LiveItem, "appointmentId" | "patientRef">): string {
  return `/patients/${i.patientRef}?teleconsult=${i.appointmentId}`;
}

/** The live state of one Teleconsultație whose window is open; null outside it or without the provider. */
export function useTeleconsultLive(appointmentId: string): { item: LiveItem; now: Date } | null {
  const live = React.useContext(LiveContext);
  const item = live?.items.get(appointmentId);
  return live && item ? { item, now: live.now } : null;
}

/** The state chip: «Vă așteaptă · 3 min» for the doctor, «În sala de așteptare» for the others. */
export function LiveChip({ item, now, className }: { item: LiveItem; now: Date; className?: string }) {
  if (!item.state) return null;
  const waiting = item.state === "waiting";
  const label =
    waiting && item.mine
      ? `Vă așteaptă${item.waitingSince ? ` · ${waitedMinutes(new Date(item.waitingSince), now)} min` : ""}`
      : LIVE_LABEL[item.state];
  return (
    <span
      role="status"
      data-live={item.state}
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]",
        waiting ? "bg-success text-white" : item.state === "in_call" ? "bg-primary-soft text-foreground" : "bg-surface-card text-muted-foreground",
        className,
      )}
    >
      {waiting && <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden />}
      {label}
    </span>
  );
}

/** Azi: the row's live state and, for the appointment's doctor, the way into the call (Q-C8). */
export function TeleconsultRowLive({ appointmentId }: { appointmentId: string }) {
  const live = useTeleconsultLive(appointmentId);
  if (!live) return null;
  const { item, now } = live;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <LiveChip item={item} now={now} />
      {item.mine && item.state !== "ended" && (
        <Link
          href={callHref(item)}
          data-doc="azi-intra-in-apel"
          className="inline-flex h-8 items-center bg-primary px-3 font-mono text-[11px] uppercase tracking-[0.04em] text-white hover:bg-primary/90"
        >
          Intră în apel
        </Link>
      )}
    </span>
  );
}
