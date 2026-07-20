"use client";

import * as React from "react";

import { AssistantPanel } from "@/features/assistant/components/AssistantPanel";

// Persistent assistant launcher (TASK-102): a floating button mounted in the
// (practice) layout for physicians, so the assistant is reachable from every
// page (schedule, review, reports). The mic affordance lands with
// push-to-talk (TASK-104).

export function AssistantLauncher() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      {open && <AssistantPanel onClose={() => setOpen(false)} />}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Închide asistentul" : "Deschide asistentul"}
        className="fixed bottom-4 right-4 z-50 flex h-12 w-12 items-center justify-center border border-primary bg-primary text-white shadow-md hover:bg-primary-strong"
      >
        {open ? "✕" : "?"}
      </button>
    </>
  );
}
