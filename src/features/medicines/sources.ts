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

export const MED_SOURCES = ["anmdmr", "canamed", "cnas"] as const;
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
    url: "https://nomenclator.anm.ro/files/nomenclator.xlsx",
    headerRow: [
      "cod cim",
      "denumire comerciala",
      "dci",
      "forma farmaceutica",
      "concentratia",
      "ambalaj",
      "cod atc",
      "detinator app",
      "numar app",
      "status",
      "link rcp",
    ],
    columns: {
      cimCode: "cod cim",
      commercialName: "denumire comerciala",
      dci: "dci",
      pharmForm: "forma farmaceutica",
      concentration: "concentratia",
      package: "ambalaj",
      atcCode: "cod atc",
      mah: "detinator app",
      appNumber: "numar app",
      appStatus: "status",
      rcpUrl: "link rcp",
    },
    tolerances: TOLERANCES,
    staleness: { warnDays: 14, alarmDays: 30 },
  },
  canamed: {
    source: "canamed",
    url: "https://preturi.ms.ro/download.php",
    headerRow: [
      "cod cim",
      "pret producator",
      "pret ridicata",
      "pret amanuntul",
      "valabil de la",
    ],
    columns: {
      cimCode: "cod cim",
      priceProducer: "pret producator",
      priceWholesale: "pret ridicata",
      priceRetail: "pret amanuntul",
      validFrom: "valabil de la",
    },
    tolerances: TOLERANCES,
    staleness: { warnDays: 30, alarmDays: 60 }, // correction windows are legitimately long
  },
  cnas: {
    source: "cnas",
    // Listing page — actual files are discovered per ordinance (§4.5).
    url: "https://cnas.ro/medicamente/",
    headerRow: ["cod cim", "sublista", "pret referinta", "procent copl"],
    columns: {
      cimCode: "cod cim",
      sublist: "sublista",
      referencePrice: "pret referinta",
      copayPercent: "procent copl",
    },
    tolerances: TOLERANCES,
    staleness: { warnDays: 14, alarmDays: 35 }, // a missed month = rejected billing
  },
};
