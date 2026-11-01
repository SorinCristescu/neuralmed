"use client";

import dynamic from "next/dynamic";

// The three visit states (capture, manual note, review) as code-split client
// components (TASK-080). The split has to happen on the client side: a
// next/dynamic call inside a Server Component (VisitSurface) still ships the
// client chunks with the page. They are still server-rendered; only their
// JavaScript arrives in its own chunk, and only for the state on screen.
export const CaptureView = dynamic(() =>
  import("@/components/features/scribe/CaptureView").then((m) => m.CaptureView),
);
export const ManualNote = dynamic(() =>
  import("@/components/features/scribe/ManualNote").then((m) => m.ManualNote),
);
export const ReviewView = dynamic(() =>
  import("@/components/features/scribe/ReviewView").then((m) => m.ReviewView),
);
// „Caută medicament” while recording (7.13 b, #179) — its own chunk, since it
// carries the medicine combobox the capture view itself does not need.
export const VisitMedicationPicks = dynamic(() =>
  import("@/components/features/scribe/VisitMedicationPicks").then((m) => m.VisitMedicationPicks),
);
