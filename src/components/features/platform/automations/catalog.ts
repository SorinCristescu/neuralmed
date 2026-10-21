import type { getNodeCatalog } from "@/features/workflows/server/workflowActions";

// The editor's view of the node registry: definitions without code, as
// returned by getNodeCatalog().
export type Catalog = NonNullable<Awaited<ReturnType<typeof getNodeCatalog>>>;
export type CatalogNode = Catalog["nodes"][number];
export type CatalogSource = Catalog["sources"][number];

/** Output ports of a node, including the ones derived from its settings (Comutator). */
export function portsOf(def: CatalogNode, params: Record<string, unknown>, onError?: string) {
  let ports: { id: string; label: string }[];
  if (def.outputs) {
    ports = def.outputs.map((id) => ({ id, label: def.portLabels[id] ?? id }));
  } else {
    const cases = Array.isArray(params.cases) ? (params.cases as unknown[]) : [];
    ports = [
      ...cases.map((c, i) => ({ id: `case${i}`, label: String(c || `ramura ${i + 1}`) })),
      { id: "other", label: "altele" },
    ];
  }
  return onError === "error_port" ? [...ports, { id: "error", label: "eroare" }] : ports;
}

export const STATUS_LABEL: Record<string, string> = {
  queued: "În coadă",
  running: "Rulează",
  waiting: "Așteaptă",
  succeeded: "Reușit",
  failed: "Eșuat",
  cancelled: "Anulat",
  skipped: "Sărit",
  draft: "Ciornă",
  active: "Activ",
  paused: "Pe pauză",
};
