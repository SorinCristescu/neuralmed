import "server-only";

import { sql } from "drizzle-orm";

import { readIdentitySnapshot } from "@/features/patients/server/identity-snapshot";
import { toE164 } from "@/lib/phone";

import {
  recordTargetSpec,
  splitLines,
  type HistoryCategory,
} from "@/features/forms/record-targets";
import { FREE_TEXT_PREFIX } from "@/features/forms/safety-types";
import type { FormSchema } from "@/features/forms/schema";
import { db1 } from "@/lib/db/tier1/client";
import { runWithAuditedSystemContext, type Tier2Tx } from "@/lib/db/session";

// Projects the record-bound answers of a submitted patient form into the
// Fișa medicală (record-targets.ts). The sibling of the allergy projection in
// declarations.ts, with the same two rules:
//
//   · EVERYTHING LANDS UNCONFIRMED. History and medication rows carry
//     source='patient_declared' and no confirming physician; identity and
//     insurance become a PENDING patient_proposed_update the physician accepts
//     or rejects (reviewProposalForContext), because every other record is
//     keyed to identity and a patient-typed value must never overwrite it.
//   · NO DUPLICATES ON A REPEAT VISIT. A patient fills this form before every
//     consultation; re-declaring "hipertensiune" must not stack a second row
//     next to the one the physician already confirmed. A row is skipped when
//     the patient already has an active one with the same code or wording.
//
// Best-effort like the allergy projection: the caller logs and continues.

export type RecordProjectionResult = {
  history: number;
  medication: number;
  supplements: number;
  proposal: boolean;
};

type HistoryEntry = {
  category: HistoryCategory;
  code: string | null;
  description: string;
};

/** Codes → their clinical label; unknown codes are dropped, never invented. */
async function resolveCodes(
  terminology: string,
  practiceId: string,
  codes: string[],
): Promise<Map<string, string>> {
  if (codes.length === 0) return new Map();
  const list = sql.join(
    codes.map((c) => sql`${c}`),
    sql`, `,
  );
  const rows = (await db1.execute(sql`
    SELECT code, label_clinical FROM tier1.terminology_item
    WHERE active AND terminology_code = ${terminology} AND code IN (${list})
    UNION ALL
    SELECT code, label_clinical FROM tier1.practice_terminology_item
    WHERE active AND terminology_code = ${terminology}
      AND practice_id = ${practiceId} AND code IN (${list})
  `)) as unknown as { code: string; label_clinical: string }[];
  return new Map(rows.map((r) => [r.code, r.label_clinical]));
}

async function logUncoded(terminology: string, practiceId: string, texts: string[]) {
  for (const raw of texts) {
    await db1.execute(sql`
      INSERT INTO tier1.terminology_uncoded
        (terminology_code, practice_id, raw_text, normalised_text)
      VALUES (${terminology}, ${practiceId}, ${raw}, lower(public.f_unaccent(${raw})))
      ON CONFLICT (terminology_code, practice_id, normalised_text)
      DO UPDATE SET occurrences = tier1.terminology_uncoded.occurrences + 1,
                    last_seen_at = NOW()
    `);
  }
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const same = (a: string | null | undefined, b: string) =>
  (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

async function collectHistory(
  schema: FormSchema,
  values: Record<string, unknown>,
  practiceId: string,
): Promise<HistoryEntry[]> {
  const out: HistoryEntry[] = [];
  for (const field of schema.fields) {
    if (!field.recordTarget) continue;
    const spec = recordTargetSpec(field.recordTarget);
    const v = values[field.key];

    if (spec.shape === "catalogue") {
      const entries = Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string")
        : [];
      const codes = entries.filter((e) => !e.startsWith(FREE_TEXT_PREFIX));
      const free = entries
        .filter((e) => e.startsWith(FREE_TEXT_PREFIX))
        .map((e) => e.slice(FREE_TEXT_PREFIX.length).trim().slice(0, 300))
        .filter(Boolean);
      const labels = await resolveCodes(spec.terminology, practiceId, codes);
      for (const code of codes) {
        const label = labels.get(code);
        if (label) out.push({ category: spec.category, code, description: label });
      }
      await logUncoded(spec.terminology, practiceId, free);
      for (const text of free) {
        out.push({ category: spec.category, code: null, description: text });
      }
    } else if (spec.shape === "lines" && spec.into === "history" && spec.category) {
      for (const line of splitLines(v)) {
        out.push({ category: spec.category, code: null, description: line });
      }
    }
  }
  return out;
}

function collectLines(
  schema: FormSchema,
  values: Record<string, unknown>,
  into: "medication" | "supplement",
): string[] {
  const out: string[] = [];
  for (const field of schema.fields) {
    if (!field.recordTarget) continue;
    const spec = recordTargetSpec(field.recordTarget);
    if (spec.shape === "lines" && spec.into === into) out.push(...splitLines(values[field.key]));
  }
  return [...new Map(out.map((l) => [l.toLowerCase(), l])).values()];
}

/** identity / insurance answers, keyed by the record column they propose. */
function collectValues(
  schema: FormSchema,
  values: Record<string, unknown>,
): { identity: Record<string, string>; insurance: Record<string, string> } {
  const identity: Record<string, string> = {};
  const insurance: Record<string, string> = {};
  for (const field of schema.fields) {
    if (!field.recordTarget) continue;
    const spec = recordTargetSpec(field.recordTarget);
    if (spec.shape !== "value") continue;
    const v = str(values[field.key]).slice(0, 300);
    if (!v) continue;
    (spec.group === "identity" ? identity : insurance)[spec.column] = v;
  }
  return { identity, insurance };
}

/** Drop the proposed values the record already holds. */
async function changedValues(
  tx: Tier2Tx,
  practiceId: string,
  patientId: string,
  proposed: { identity: Record<string, string>; insurance: Record<string, string> },
) {
  const record = await readIdentitySnapshot(tx, practiceId, patientId);
  const current: Record<string, string | null | undefined> = {
    firstName: record?.firstName,
    familyName: record?.familyName,
    cnp: record?.cnp,
    dateOfBirth: record?.dateOfBirth,
    phone: record?.phone,
    email: record?.email,
    sex: record?.sex,
    citizenship: record?.citizenship,
    idDocType: record?.idDocType,
    idDocNumber: record?.idDocNumber,
    // The older single «Adresă» answer compares against the three parts.
    address: record ? [record.addressLine, record.addressCity, record.addressCounty].filter(Boolean).join(", ") : null,
    addressLine: record?.addressLine,
    addressCity: record?.addressCity,
    addressCounty: record?.addressCounty,
    familyDoctor: record?.familyDoctor,
  };
  // The same number or CNP written another way is no change (lib/phone).
  const proposedIdentity = { ...proposed.identity };
  if (proposedIdentity.phone && toE164(proposedIdentity.phone) === record?.phone) delete proposedIdentity.phone;
  if (proposedIdentity.cnp) proposedIdentity.cnp = proposedIdentity.cnp.replace(/\s/g, "");
  const insured = record?.insurance.insured;
  const currentIns: Record<string, string | null | undefined> = {
    insured: insured === null || insured === undefined ? null : insured ? "da" : "nu",
    houseCode: record?.insurance.houseCode,
    category: record?.insurance.category,
    exemptionBasis: record?.insurance.exemptionBasis,
    validFrom: record?.insurance.validFrom,
    validTo: record?.insurance.validTo,
  };
  const identity = Object.fromEntries(
    Object.entries(proposedIdentity).filter(([k, v]) => !same(current[k], v)),
  );
  const insurance = Object.fromEntries(
    Object.entries(proposed.insurance).filter(([k, v]) => !same(currentIns[k], v)),
  );
  return { identity, insurance };
}

export async function projectRecordTargets(params: {
  practiceId: string;
  patientId: string;
  schema: FormSchema;
  values: Record<string, unknown>;
}): Promise<RecordProjectionResult> {
  const result: RecordProjectionResult = {
    history: 0,
    medication: 0,
    supplements: 0,
    proposal: false,
  };
  if (!params.schema.fields.some((f) => f.recordTarget)) return result;

  const { practiceId, patientId } = params;
  const history = await collectHistory(params.schema, params.values, practiceId);
  const medication = collectLines(params.schema, params.values, "medication");
  const supplements = collectLines(params.schema, params.values, "supplement");
  const proposed = collectValues(params.schema, params.values);

  await runWithAuditedSystemContext(
    practiceId,
    {
      action: "patient_history.write",
      resourceTable: "tier2.patient_history_item",
      patientId,
    },
    async (tx) => {
      for (const h of history) {
        const rows = (await tx.execute(sql`
          insert into tier2.patient_history_item
            (patient_id, practice_id, category, item_code, description, status, source)
          select ${patientId}, ${practiceId}, ${h.category}, ${h.code},
                 ${h.description}, 'active', 'patient_declared'
          where not exists (
            select 1 from tier2.patient_history_item x
            where x.patient_id = ${patientId} and x.practice_id = ${practiceId}
              and x.category = ${h.category} and x.status = 'active'
              and (${h.code}::text is not null and x.item_code = ${h.code}
                   or lower(x.description) = lower(${h.description}))
          )
          returning id
        `)) as unknown as { id: string }[];
        result.history += rows.length;
      }

      for (const name of medication) {
        const rows = (await tx.execute(sql`
          insert into tier2.patient_medication
            (patient_id, practice_id, free_text, status, source)
          select ${patientId}, ${practiceId}, ${name}, 'active', 'patient_declared'
          where not exists (
            select 1 from tier2.patient_medication x
            where x.patient_id = ${patientId} and x.practice_id = ${practiceId}
              and x.status = 'active' and lower(x.free_text) = lower(${name})
          )
          returning id
        `)) as unknown as { id: string }[];
        result.medication += rows.length;
      }

      for (const name of supplements) {
        const rows = (await tx.execute(sql`
          insert into tier2.patient_supplement
            (patient_id, practice_id, free_text, status, source)
          select ${patientId}, ${practiceId}, ${name}, 'active', 'patient_declared'
          where not exists (
            select 1 from tier2.patient_supplement x
            where x.patient_id = ${patientId} and x.practice_id = ${practiceId}
              and x.status = 'active' and lower(x.free_text) = lower(${name})
          )
          returning id
        `)) as unknown as { id: string }[];
        result.supplements += rows.length;
      }

      const changed = await changedValues(tx, practiceId, patientId, proposed);
      const payload: Record<string, unknown> = { source: "intake", ...changed.identity };
      if (Object.keys(changed.insurance).length > 0) payload.insurance = changed.insurance;
      if (Object.keys(payload).length > 1) {
        // The same answers on the next visit, before anyone reviewed the first
        // proposal, would only queue a duplicate.
        const rows = (await tx.execute(sql`
          insert into tier2.patient_proposed_update
            (patient_id, practice_id, target, payload, status)
          select ${patientId}, ${practiceId}, 'demographics',
                 ${JSON.stringify(payload)}::jsonb, 'pending'
          where not exists (
            select 1 from tier2.patient_proposed_update x
            where x.patient_id = ${patientId} and x.practice_id = ${practiceId}
              and x.status = 'pending'
              and x.payload = ${JSON.stringify(payload)}::jsonb
          )
          returning id
        `)) as unknown as { id: string }[];
        result.proposal = rows.length > 0;
      }
    },
  );

  return result;
}
