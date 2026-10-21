"use client";

import dynamic from "next/dynamic";

// The canvas pulls React Flow; load it only on the editor page, client-side.
export const EditorLoader = dynamic(
  () => import("./WorkflowEditor").then((m) => m.WorkflowEditor),
  {
    ssr: false,
    loading: () => (
      <p className="p-8 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Se încarcă editorul…</p>
    ),
  },
);
