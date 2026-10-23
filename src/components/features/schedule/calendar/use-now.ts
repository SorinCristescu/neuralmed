"use client";

import * as React from "react";

import { toAppTime } from "@/lib/datetime";

import { confirmationAlert, type ConfirmationAlert } from "./helpers";
import type { CalendarAppointment } from "./types";

// One shared clock for every appointment on screen, ticking every 15 s, so the
// confirmation alert starts and stops on time without a timer per event.
// The server snapshot is 0 ("no time yet"): the alert is drawn only after
// hydration, so server and client markup agree.

const TICK_MS = 15_000;
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useNow(): Date | null {
  const ms = React.useSyncExternalStore(
    subscribe,
    () => now,
    () => 0,
  );
  // Romania wall time, like the appointments it is compared with (lib/datetime).
  return React.useMemo(() => (ms === 0 ? null : toAppTime(new Date(ms))), [ms]);
}

/** The live confirmation alert for one appointment (null before hydration). */
export function useConfirmationAlert(
  appointment: Pick<CalendarAppointment, "status" | "startsAt">,
): ConfirmationAlert {
  const current = useNow();
  return current ? confirmationAlert(appointment, current) : null;
}
