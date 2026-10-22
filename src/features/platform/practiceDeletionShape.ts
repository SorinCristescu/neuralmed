// «Șterge cabinetul» (0104): what the dialog shows and what the delete
// reports. Client-safe and pure.

/** Rows per table (`schema.table` → count), as tier1.practice_footprint returns. */
export type Footprint = Record<string, number>;

export type FootprintLine = { label: string; count: number };

export type DeletionPreview = {
  practiceId: string;
  name: string;
  lines: FootprintLine[];
  /** Signed clinical record rows: notes, amendments, prescriptions, signatures. */
  clinicalRecords: number;
  files: number;
  external: { clerk: boolean; stripe: boolean; twilio: boolean };
};

export type DeletionStep = { step: string; ok: boolean; detail?: string };

// The groups the dialog names; everything else is summed into «Alte date».
const GROUPS: { label: string; tables: string[] }[] = [
  { label: "Membri", tables: ["tier1.members"] },
  { label: "Pacienți doar ai acestui cabinet", tables: ["tier2.patients"] },
  { label: "Programări", tables: ["tier1.appointments"] },
  { label: "Vizite", tables: ["tier2.visits"] },
  { label: "Note clinice", tables: ["tier2.notes", "tier2.note_amendments"] },
  { label: "Rețete", tables: ["tier2.prescriptions"] },
  {
    label: "Documente medicale",
    tables: ["tier2.referral_letters", "tier2.medical_certificate", "tier2.lab_documents", "tier2.visit_document"],
  },
  { label: "Rezultate de analize", tables: ["tier2.lab_results"] },
  { label: "Conversații", tables: ["tier2.conversations"] },
];

const CLINICAL = [
  "tier2.notes",
  "tier2.note_amendments",
  "tier2.prescriptions",
  "tier2.prescription_line",
  "tier2.document_signature",
  "tier2.signing_attempt",
];

/** The dialog's lines (only non-zero ones) and the signed-record count. */
export function summarizeFootprint(footprint: Footprint): {
  lines: FootprintLine[];
  clinicalRecords: number;
} {
  const named = new Set(GROUPS.flatMap((g) => g.tables));
  const sum = (tables: string[]) => tables.reduce((n, t) => n + (footprint[t] ?? 0), 0);
  const lines = GROUPS.map((g) => ({ label: g.label, count: sum(g.tables) })).filter((l) => l.count > 0);
  const other = Object.entries(footprint)
    .filter(([t]) => !named.has(t))
    .reduce((n, [, c]) => n + c, 0);
  if (other > 0) lines.push({ label: "Alte date (setări, programul, formulare…)", count: other });
  return { lines, clinicalRecords: sum(CLINICAL) };
}

/** The typed confirmation must be the cabinet's exact name (spaces trimmed). */
export function confirmationMatches(typed: string, name: string): boolean {
  return typed.trim() === name.trim() && name.trim().length > 0;
}
