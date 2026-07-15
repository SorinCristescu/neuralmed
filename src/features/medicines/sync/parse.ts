import type { SourceConfig } from "../sources";
import { fingerprintHeaders, normalizeHeader } from "./fingerprint";

// XLSX → mapped rows, pure over a Buffer (brief §4.2). The FIRST step is the
// schema-fingerprint check: on mismatch we abort with the observed vs
// expected headers — never positional parsing, never fuzzy matching.

export type ParseResult =
  | { ok: true; rows: Record<string, string>[]; fingerprint: string }
  | {
      ok: false;
      kind: "schema_drift" | "parse_error";
      fingerprint?: string;
      detail: Record<string, unknown>;
    };

function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    // exceljs rich text / formula / hyperlink cell values
    const v = value as {
      richText?: { text: string }[];
      text?: string;
      result?: unknown;
      hyperlink?: string;
    };
    if (v.richText) return v.richText.map((r) => r.text).join("");
    if (v.hyperlink && v.text) return v.hyperlink; // keep the URL, not the anchor text
    if (v.text != null) return String(v.text);
    if (v.result != null) return cellText(v.result);
    return "";
  }
  return String(value);
}

export async function parseXlsx(
  bytes: Uint8Array,
  config: SourceConfig,
): Promise<ParseResult> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer);
  } catch (err) {
    return {
      ok: false,
      kind: "parse_error",
      detail: { message: `Fișier XLSX ilizibil: ${String(err)}` },
    };
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 1) {
    return {
      ok: false,
      kind: "parse_error",
      detail: { message: "Fișier fără foi de calcul sau fără rânduri." },
    };
  }

  const headerCells: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell) => {
    headerCells.push(cellText(cell.value));
  });
  // Drop trailing empty header cells before fingerprinting.
  while (headerCells.length && normalizeHeader(headerCells.at(-1)!) === "") {
    headerCells.pop();
  }

  const expected = fingerprintHeaders(config.headerRow);
  const observed = fingerprintHeaders(headerCells);
  if (observed !== expected) {
    return {
      ok: false,
      kind: "schema_drift",
      fingerprint: observed,
      detail: {
        expectedHeaders: config.headerRow,
        observedHeaders: headerCells.map(normalizeHeader),
      },
    };
  }

  // Fingerprint matched → the known column mapping is safe to use.
  const indexByField: Record<string, number> = {};
  const normalized = headerCells.map(normalizeHeader);
  for (const [field, header] of Object.entries(config.columns)) {
    indexByField[field] = normalized.indexOf(header) + 1; // exceljs is 1-based
  }

  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const mapped: Record<string, string> = {};
    let empty = true;
    for (const [field, col] of Object.entries(indexByField)) {
      const text = cellText(row.getCell(col).value).trim();
      mapped[field] = text;
      if (text !== "") empty = false;
    }
    if (!empty) rows.push(mapped);
  }

  return { ok: true, rows, fingerprint: observed };
}
