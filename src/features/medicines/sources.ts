// Declarative per-source ingestion config (brief §4.2) — the medicines
// equivalent of the migration adapters' column maps. An upstream format
// change is handled by a HUMAN editing this file in a reviewed PR, never by
// the parser guessing a mapping (§2.4).
//
// `headerRow` is the expected normalised header row IN ORDER; the schema
// fingerprint is derived from it (fingerprint.ts), so the reviewable diff is
// the headers themselves, not an opaque hash.
//
// BOOTSTRAP: the ANMDMR/CANAMED/CNAS header rows below are placeholders from
// the brief until the first real file is downloaded and inspected. Until
// then a live sync fails loud with schema_drift — by design.

export const MED_SOURCES = ["anmdmr"] as const;
export type MedSource = (typeof MED_SOURCES)[number];

export type SourceConfig = {
  source: MedSource;
  url: string;
  /** Expected normalised header row, in order (see normalizeHeader). */
  headerRow: string[];
  /** canonical field -> normalised upstream header */
  columns: Record<string, string>;
  tolerances: {
    priceJumpPct: number; // §4.3: price change beyond ±X% escalates
    massChangePct: number; // §4.3: >N% of rows changed escalates
    rowDropPct: number; // §4.3: row count drop >N% escalates
  };
  staleness: { warnDays: number; alarmDays: number }; // §5.4
};

const TOLERANCES = { priceJumpPct: 30, massChangePct: 25, rowDropPct: 10 };

export const SOURCE_CONFIGS: Record<MedSource, SourceConfig> = {
  anmdmr: {
    source: "anmdmr",
    // Public nomenclator export — the direct .xlsx the "Descarcă Varianta
    // Excel" button targets (verified 2026-07-17: 20 cols, ~32k rows).
    // headerRow/columns are calibrated to this real file.
    url: "https://nomenclator.anm.ro/files/nomenclator.xlsx",
    headerRow: [
      "cod cim",
      "denumire comerciala",
      "dci",
      "forma farmaceutica",
      "concentratie",
      "firma / tara producatoare app",
      "firma / tara detinatoare app",
      "cod atc",
      "actiune terapeutica",
      "prescriptie",
      "nr / data ambalaj app",
      "ambalaj",
      "volum ambalaj",
      "valabilitate ambalaj",
      "bulina",
      "diez",
      "stea",
      "triunghi",
      "dreptunghi",
      "data actualizare",
    ],
    // The nomenclator lists only currently-authorised medicines and carries no
    // status/RCP-link column, so appStatus/rcpUrl stay null from this source.
    columns: {
      cimCode: "cod cim",
      commercialName: "denumire comerciala",
      dci: "dci",
      pharmForm: "forma farmaceutica",
      concentration: "concentratie",
      package: "ambalaj",
      atcCode: "cod atc",
      mah: "firma / tara detinatoare app",
      appNumber: "nr / data ambalaj app",
      producer: "firma / tara producatoare app",
      therapeuticAction: "actiune terapeutica",
      prescription: "prescriptie",
      packageVolume: "volum ambalaj",
      packageValidity: "valabilitate ambalaj",
      symBulina: "bulina",
      symDiez: "diez",
      symStea: "stea",
      symTriunghi: "triunghi",
      symDreptunghi: "dreptunghi",
    },
    tolerances: TOLERANCES,
    staleness: { warnDays: 14, alarmDays: 30 },
  },
};
