import ExcelJS from "exceljs";

// XLSX fixtures built in-memory at test time (deterministic, no binary files
// in git). Headers use the REAL upstream display form — diacritics, mixed
// case, stray spaces — to prove header normalisation (fingerprint.ts) earns
// its keep.

export async function buildXlsx(
  headers: string[],
  rows: (string | number)[][],
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

// Display-form ANMDMR headers → normalise to sources.ts anmdmr.headerRow.
export const ANMDMR_HEADERS = [
  "Cod CIM",
  "Denumire  comercială",
  "DCI",
  "Formă farmaceutică",
  "Concentrația",
  "Ambalaj",
  "Cod ATC",
  "Deținător APP",
  "Număr APP",
  "Status",
  "Link RCP",
];

export type AnmdmrFixtureRow = {
  cim: string;
  name: string;
  dci?: string;
  form?: string;
  concentration?: string;
  pack?: string;
  atc?: string;
  mah?: string;
  appNumber?: string;
  status?: string;
  rcpUrl?: string;
};

export function anmdmrRow(r: AnmdmrFixtureRow): string[] {
  return [
    r.cim,
    r.name,
    r.dci ?? "",
    r.form ?? "",
    r.concentration ?? "",
    r.pack ?? "",
    r.atc ?? "",
    r.mah ?? "",
    r.appNumber ?? "",
    r.status ?? "autorizat",
    r.rcpUrl ?? "",
  ];
}

export async function buildAnmdmrXlsx(
  rows: AnmdmrFixtureRow[],
  headers: string[] = ANMDMR_HEADERS,
): Promise<Uint8Array> {
  return buildXlsx(headers, rows.map(anmdmrRow));
}

// CANAMED price file (Phase B).
export const CANAMED_HEADERS = [
  "Cod CIM",
  "Preț producător",
  "Preț ridicata",
  "Preț amănuntul",
  "Valabil de la",
];

export async function buildCanamedXlsx(
  rows: {
    cim: string;
    producer?: string;
    wholesale?: string;
    retail: string;
    validFrom: string;
  }[],
): Promise<Uint8Array> {
  return buildXlsx(
    CANAMED_HEADERS,
    rows.map((r) => [
      r.cim,
      r.producer ?? "",
      r.wholesale ?? "",
      r.retail,
      r.validFrom,
    ]),
  );
}

// CNAS sublist file (Phase B).
export const CNAS_HEADERS = [
  "Cod CIM",
  "Sublista",
  "Preț referință",
  "Procent copl",
];

export async function buildCnasXlsx(
  rows: {
    cim: string;
    sublist: string;
    referencePrice?: string;
    copay?: string;
  }[],
): Promise<Uint8Array> {
  return buildXlsx(
    CNAS_HEADERS,
    rows.map((r) => [r.cim, r.sublist, r.referencePrice ?? "", r.copay ?? ""]),
  );
}
