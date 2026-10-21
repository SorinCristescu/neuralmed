import ExcelJS from "exceljs";

// XLSX fixtures built in-memory at test time (deterministic, no binary files
// in git). Headers use the REAL upstream display form — diacritics, mixed
// case, stray spaces — to prove header normalisation (fingerprint.ts) earns
// its keep.

// Every build gets its own document date, so two builds of the same rows are
// different bytes (same content) even within one second. The sync's
// idempotency test relies on that: same content in new bytes must apply with
// zero changes; only the very same bytes are a hash no-op.
let builds = 0;

export async function buildXlsx(
  headers: string[],
  rows: (string | number)[][],
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.created = wb.modified = new Date(Date.UTC(2026, 0, 1) + ++builds * 1000);
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

// Display-form ANMDMR headers → normalise to sources.ts anmdmr.headerRow
// (the real 20-column nomenclator export, calibrated 2026-07-17). Diacritics,
// mixed case and a doubled space prove header normalisation earns its keep.
export const ANMDMR_HEADERS = [
  "Cod CIM",
  "Denumire  comercială",
  "DCI",
  "Formă farmaceutică",
  "Concentrație",
  "Firma / Țara producătoare APP",
  "Firma / Țara deținătoare APP",
  "Cod ATC",
  "Acțiune terapeutică",
  "Prescripție",
  "Nr / Data ambalaj APP",
  "Ambalaj",
  "Volum ambalaj",
  "Valabilitate ambalaj",
  "Bulina",
  "Diez",
  "Stea",
  "Triunghi",
  "Dreptunghi",
  "Data actualizare",
];

// The nomenclator lists only authorised medicines and has no status or RCP
// column (RCP links come from the separate scraper), so neither is a field.
export type AnmdmrFixtureRow = {
  cim: string;
  name: string;
  dci?: string;
  form?: string;
  concentration?: string;
  producer?: string;
  mah?: string;
  atc?: string;
  therapeuticAction?: string;
  prescription?: string;
  appNumber?: string;
  pack?: string;
  packVolume?: string;
  packValidity?: string;
  updatedAt?: string;
};

export function anmdmrRow(r: AnmdmrFixtureRow): string[] {
  return [
    r.cim,
    r.name,
    r.dci ?? "",
    r.form ?? "",
    r.concentration ?? "",
    r.producer ?? "",
    r.mah ?? "",
    r.atc ?? "",
    r.therapeuticAction ?? "",
    r.prescription ?? "",
    r.appNumber ?? "",
    r.pack ?? "",
    r.packVolume ?? "",
    r.packValidity ?? "",
    "", // bulina
    "", // diez
    "", // stea
    "", // triunghi
    "", // dreptunghi
    r.updatedAt ?? "",
  ];
}

export async function buildAnmdmrXlsx(
  rows: AnmdmrFixtureRow[],
  headers: string[] = ANMDMR_HEADERS,
): Promise<Uint8Array> {
  return buildXlsx(headers, rows.map(anmdmrRow));
}
