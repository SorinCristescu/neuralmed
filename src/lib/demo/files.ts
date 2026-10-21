// The demo cabinets' shared static files (docs/plans/cabinet-demo.md §Step 5).
// Pure (no DB, no server-only), so scripts can list them.

import { buildBlueprint } from "@/lib/demo/blueprint";

/** Bump with the blueprint; old files stay valid for old cabinets until the reset. */
export const DEMO_SEED_VERSION = 2;
export const DEMO_FILES_PREFIX = `demo-blueprint/v${DEMO_SEED_VERSION}`;

export const labFilePath = (prefix: string, patientKey: string, n: number) =>
  `${prefix}/lab/${patientKey}-lab-${n + 1}.pdf`;
export const docFilePath = (prefix: string, patientKey: string, n: number) =>
  `${prefix}/documents/${patientKey}-doc-${n + 1}.pdf`;

/**
 * The static PDFs the seeded rows point at (upload once per DEMO_SEED_VERSION
 * to the demo bucket). Paths are stable; titles are this week's file names.
 */
export function demoStaticFiles(today: Date = new Date()): { path: string; title: string }[] {
  return buildBlueprint(today).patients.flatMap((p) => [
    ...p.labs.flatMap((l, n) => (l.doc ? [{ path: labFilePath(DEMO_FILES_PREFIX, p.key, n), title: l.doc }] : [])),
    ...p.issued.map((d, n) => ({ path: docFilePath(DEMO_FILES_PREFIX, p.key, n), title: d.name })),
  ]);
}
