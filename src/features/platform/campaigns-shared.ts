// Client-safe campaign types + constants. Split out of server/campaigns.ts
// (which is `server-only` — it does DB access + node:crypto) so the
// CampaignBoard client component can import the pipeline statuses (a runtime
// value) and the CabinetTarget shape without dragging the server module into
// the browser bundle. server/campaigns.ts re-exports these for server callers.

export const PIPELINE_STATUSES = [
  "identificat",
  "calificat",
  "contactat",
  "demo_programat",
  "pilot",
  "client",
  "respins",
  "inactiv",
] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

export type CabinetTarget = {
  id: string;
  denumire: string;
  cui: string;
  specialitate: string | null;
  judet: string | null;
  oras: string | null;
  adresa: string | null;
  telefonReceptie: string | null;
  emailCabinet: string | null;
  inContractCnas: boolean | null;
  sursa: string;
  status: PipelineStatus;
  notes: string | null;
  optedOut: boolean;
};
