import "server-only";

import { inArray, sql } from "drizzle-orm";

import { labDocStore, type DocStore } from "@/features/lab/server/documents";
import { runWithAuditedPatientContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// The Fișa's lab results and documents in the portal (ticket #91). Read in
// the account's own context: the database shows a result only once a Medic
// confirmed it, and only the documents the cabinet issued (0126). The values
// and reference ranges are shown exactly as the lab printed them; nothing here
// judges a value normal or abnormal (0042).

export type PortalLabResult = {
  id: string;
  testName: string;
  valueText: string;
  unit: string | null;
  referenceRange: string | null;
  lab: string;
  collectedAt: string; // YYYY-MM-DD
  practiceName: string;
};

export type PortalDocument = {
  id: string;
  title: string;
  issuedAt: string; // ISO
  practiceName: string;
};

/** A Notă de la medic (#92): what the Medic wrote or approved for the Pacient. */
export type PortalPhysicianNote = {
  id: string;
  body: string;
  sentAt: string; // ISO
  physicianName: string;
  practiceName: string;
};

export type PortalLabsAndDocuments = { labs: PortalLabResult[]; documents: PortalDocument[]; notes: PortalPhysicianNote[] };

async function practiceNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db1.select({ id: practices.id, name: practices.name }).from(practices).where(inArray(practices.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** The confirmed results and the issued documents of one Pacient of the account; null when not the account's. */
export async function portalLabsAndDocuments(ctx: PatientPortalContext, patientId?: string): Promise<PortalLabsAndDocuments | null> {
  const data = await runWithAuditedPatientContext(
    ctx,
    { action: "portal.read", resourceTable: "tier2.lab_results" },
    async (tx, patient) => {
      const labs = (await tx.execute(sql`
        select id, test_name, value_text, unit, reference_range, performed_by_lab,
               to_char(collected_at, 'YYYY-MM-DD') as collected_at, practice_id
          from tier2.lab_results
         where patient_id = ${patient.id} and status = 'confirmed'
         order by collected_at desc, test_name
      `)) as unknown as {
        id: string;
        test_name: string;
        value_text: string;
        unit: string | null;
        reference_range: string | null;
        performed_by_lab: string;
        collected_at: string;
        practice_id: string;
      }[];
      const documents = (await tx.execute(sql`
        select id, file_name, created_at, practice_id
          from tier2.lab_documents
         where patient_id = ${patient.id} and kind = 'issued_document'
         order by created_at desc
      `)) as unknown as { id: string; file_name: string; created_at: string | Date; practice_id: string }[];
      const notes = (await tx.execute(sql`
        select id, body, created_at, practice_id, physician_id
          from tier2.physician_notes
         where patient_id = ${patient.id}
         order by created_at desc
      `)) as unknown as { id: string; body: string; created_at: string | Date; practice_id: string; physician_id: string }[];
      return { labs, documents, notes };
    },
    undefined,
    { patientId },
  );
  if (!data) return null;
  const names = await practiceNames([
    ...data.labs.map((l) => l.practice_id),
    ...data.documents.map((d) => d.practice_id),
    ...data.notes.map((n) => n.practice_id),
  ]);
  const name = (id: string) => names.get(id) ?? "Cabinet medical";
  const physicianIds = [...new Set(data.notes.map((n) => n.physician_id))];
  const physicians = physicianIds.length
    ? new Map(
        (await db1.select({ id: members.id, name: members.displayName }).from(members).where(inArray(members.id, physicianIds))).map((m) => [
          m.id,
          m.name,
        ]),
      )
    : new Map<string, string>();
  return {
    labs: data.labs.map((l) => ({
      id: l.id,
      testName: l.test_name,
      valueText: l.value_text,
      unit: l.unit,
      referenceRange: l.reference_range,
      lab: l.performed_by_lab,
      collectedAt: l.collected_at,
      practiceName: name(l.practice_id),
    })),
    documents: data.documents.map((d) => ({
      id: d.id,
      title: d.file_name,
      issuedAt: new Date(d.created_at).toISOString(),
      practiceName: name(d.practice_id),
    })),
    notes: data.notes.map((n) => ({
      id: n.id,
      body: n.body,
      sentAt: new Date(n.created_at).toISOString(),
      physicianName: physicians.get(n.physician_id) ?? "Medicul",
      practiceName: name(n.practice_id),
    })),
  };
}

/** An issued document's PDF, for the serving route; null when it is not one of the Pacient's. */
export async function portalDocumentFile(
  ctx: PatientPortalContext,
  documentId: string,
  patientId?: string,
  store: DocStore = labDocStore,
): Promise<{ title: string; bytes: Uint8Array } | null> {
  const row = await runWithAuditedPatientContext(
    ctx,
    { action: "portal.read", resourceTable: "tier2.lab_documents", resourceId: documentId },
    async (tx, patient) => {
      const [r] = (await tx.execute(sql`
        select file_name, storage_path from tier2.lab_documents
         where id = ${documentId} and patient_id = ${patient.id} and kind = 'issued_document'
      `)) as unknown as { file_name: string; storage_path: string }[];
      return r ?? null;
    },
    undefined,
    { patientId },
  );
  if (!row) return null;
  return { title: row.file_name, bytes: await store.download(row.storage_path) };
}
