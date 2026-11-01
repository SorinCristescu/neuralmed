"use client";

import * as React from "react";

import { Hint } from "@/components/ui/hint";
import { formatAppTime } from "@/lib/datetime";

// Wall clock in the top bar, in the practice's zone (Europe/Bucharest) like
// every other timestamp in the app.
//
// Renders nothing on the server and until mounted: the server's clock and
// the browser's are never the same instant, and emitting a time during SSR
// is a guaranteed hydration mismatch.
export function Clock() {
  const [time, setTime] = React.useState<string | null>(null);

  React.useEffect(() => {
    // No format argument: this is formatAppTime's own default
    // ("d MMMM yyyy, HH:mm", Romanian locale), so the top bar reads the date
    // exactly the way every other timestamp in the app does.
    const tick = () => setTime(formatAppTime(new Date()));
    tick();
    // Still every second even though the display resolves to minutes: it is
    // what makes the minute roll over on time rather than up to a minute late.
    // The state only changes when the string does — React bails out of the
    // re-render on an identical value.
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    // Below, right-aligned: the clock is flush with the top bar's right edge,
    // and a hint to its left would lie over the bell beside it.
    <Hint
      text="Ora României, după care se afișează toate orele din aplicație"
      side="bottom"
      align="end"
    >
      <span
        // Matches the breadcrumb beside it: same mono face, same text-xs, same
        // tracking — at that size a different letter-spacing reads as a mistake
        // rather than as emphasis. tabular-nums keeps the time from reflowing
        // the line as the digits change.
        className="shrink-0 font-mono text-xs tracking-[0.04em] tabular-nums text-muted-foreground"
        aria-label="Data și ora curentă"
      >
        {time ?? ""}
      </span>
    </Hint>
  );
}
