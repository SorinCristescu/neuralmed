"use client";

import * as React from "react";

import { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import type { AssistantConfig } from "@/features/assistant/server/config";
import { AssistantPanel } from "@/features/assistant/components/AssistantPanel";
import { AssistantWake } from "@/features/assistant/components/AssistantWake";

// Persistent assistant launcher (TASK-102): a floating button mounted in the
// (practice) layout for physicians, so the assistant is reachable from every
// page. When the member chose continuous mode (TASK-106), the on-device wake
// engine arms alongside it — a wake opens the panel.

export function AssistantLauncher() {
  const [open, setOpen] = React.useState(false);
  const [config, setConfig] = React.useState<AssistantConfig | null>(null);

  React.useEffect(() => {
    let live = true;
    void getMyAssistantConfig()
      .then((c) => live && setConfig(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      {config?.activationMode === "continuous" && (
        <AssistantWake
          assistantName={config.assistantName}
          onWake={() => setOpen(true)}
        />
      )}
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
