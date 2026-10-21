// The company details every legal page quotes. The bracketed values are
// placeholders: fill them in here once and every page picks them up.

export const COMPANY = {
  name: "[DENUMIRE SRL]",
  cui: "[CUI]",
  regCom: "[NR. REGISTRUL COMERȚULUI]",
  address: "[SEDIU SOCIAL]",
  email: "office@neuralmed.io",
  site: "neuralmed.io",
} as const;

// Version shown on every legal page. Bump `updated` on any text change.
export const LEGAL_VERSION = { version: "0.1", updated: "2026-10-21" } as const;

// True until counsel approves the texts. While true, each page shows a
// visible "draft under legal review" notice.
export const LEGAL_DRAFT = true;

export const ANSPDCP = {
  name: "Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal (ANSPDCP)",
  address: "B-dul G-ral. Gheorghe Magheru nr. 28-30, sector 1, București",
  site: "www.dataprotection.ro",
} as const;
