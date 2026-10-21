"use client";

import dynamic from "next/dynamic";

// "Emite document" with its form renderer (and its zod value schema) in its
// own chunk, so the patient record does not ship it up front (TASK-080).
// Still server-rendered: the trigger button is in the HTML from the start.
export const IssueDocumentDialog = dynamic(() =>
  import("@/components/features/documents/IssueDocumentDialog").then((m) => m.IssueDocumentDialog),
);
