"use client";

import dynamic from "next/dynamic";

// React Flow is client-only; load the conversation map lazily, like the
// Automatizări editor (EditorLoader.tsx).
export const ReceptionFlowLoader = dynamic(
  () => import("./ReceptionFlowView").then((m) => m.ReceptionFlowView),
  {
    ssr: false,
    loading: () => (
      <p className="p-8 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Se încarcă schema…</p>
    ),
  },
);
