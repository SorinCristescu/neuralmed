import "server-only";

import type { FormField } from "@/features/forms/schema";
import { STARTERS } from "@/features/forms/starters";
import { encodeValue } from "@/features/scribe/server/note-fields";
import type { ExtractedField } from "@/lib/ai/extraction/extract";
import type { BlueprintPatient, DemoPhysicianKey } from "@/lib/demo/blueprint";
import { NOTE_STARTER } from "@/lib/demo/blueprint";
import { json, type Row } from "@/lib/demo/builders/bulk";

// Note fields for the demo: a blueprint consultation (template-neutral) →
// the values of the physician's clinical-note template, in the SAME shapes
// confirm.ts writes (numbers as strings, diagnostic = [{code, name}],
// tratament = MedicationLine[] with confirmedAt) and the same column choice
// as the app's codec (encodeValue), so the visit page, the note and the
// review surface read seeded rows exactly like real ones.

type Visit = BlueprintPatient["visits"][number];

/** The template's reviewable fields (sections dropped), in order. */
export function noteTemplateFields(physician: DemoPhysicianKey): FormField[] {
  const starter = STARTERS[NOTE_STARTER[physician]];
  if (!starter) throw new Error(`starter ${NOTE_STARTER[physician]} missing`);
  return starter.schema.fields.filter((f) => f.type !== "section");
}

export function medicationLines(visit: Visit, confirmedAt: string) {
  return visit.rx.map((l) => ({
    drug: l.name,
    dose: l.dose,
    frequency: l.freq,
    duration: `${l.days} de zile`,
    confirmedAt,
  }));
}

/** Template values of a confirmed consultation; null = not answered. */
export function noteValues(input: {
  physician: DemoPhysicianKey;
  patient: BlueprintPatient;
  visit: Visit;
  diagnoses: { code: string; name: string }[];
  confirmedAt: string;
  /** "YYYY-MM-DD" of the next control, or null. */
  controlDate: string | null;
}): Record<string, unknown> {
  const { visit: v, patient: p } = input;
  const n = v.note;
  const tratament = v.rx.length > 0 ? medicationLines(v, input.confirmedAt) : null;
  if (input.physician === "owner") {
    return {
      motivul_prezentarii: n.motiv,
      istoric_cardiovascular: n.istoric ?? null,
      factori_de_risc: p.riskFactors && p.riskFactors.length > 0 ? p.riskFactors : null,
      tensiune_sistolica: String(v.vitals.sys),
      tensiune_diastolica: String(v.vitals.dia),
      frecventa_cardiaca: String(v.vitals.hr),
      ritm: n.ritm ?? "sinusal",
      sufluri: n.examen ?? null,
      semne_de_alarma: n.alarma ?? false,
      diagnostic: input.diagnoses,
      tratament,
      recomandari: n.plan,
      data_control: input.controlDate,
    };
  }
  return {
    motivul_prezentarii: n.motiv,
    istoricul_bolii_actuale: n.istoric ?? null,
    istoric_relevant_nou: null,
    screening_preventiv: n.screening && n.screening.length > 0 ? n.screening : null,
    vaccinari: n.vaccinari ?? null,
    boli_cronice_in_evidenta: n.cronice ?? null,
    examen_pe_aparate: n.examen ?? null,
    context_social_functional: n.context ?? null,
    investigatii_efectuate: n.investigatii ?? null,
    investigatii_recomandate: n.investigatiiRecomandate ?? null,
    diagnostic: input.diagnoses,
    plan_terapeutic: n.plan,
    tratament,
    urmarire: n.urmarire ?? null,
  };
}

/** notes.fields: only answered fields, like assembleNote(). */
export function noteFieldsJson(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined));
}

/** tier2.visit_note_field rows: one per field. */
export function noteFieldRows(input: {
  physician: DemoPhysicianKey;
  visitId: string;
  practiceId: string;
  physicianId: string;
  values: Record<string, unknown>;
  /** Confirmed note: confirmed rows, answered fields only. Draft: every field, pending. */
  mode:
    | { kind: "confirmed"; at: string }
    | { kind: "draft"; at: string; meta: Record<string, { confidence: number; evidence: string | null }> };
  newId: () => string;
}): Row[] {
  const rows: Row[] = [];
  for (const field of noteTemplateFields(input.physician)) {
    const value = input.values[field.key] ?? null;
    if (input.mode.kind === "confirmed" && value === null) continue;
    const cols = encodeValue(value as ExtractedField["value"], field.type);
    const confirmed = input.mode.kind === "confirmed";
    const meta = input.mode.kind === "draft" ? input.mode.meta[field.key] : undefined;
    rows.push({
      id: input.newId(),
      visit_id: input.visitId,
      practice_id: input.practiceId,
      physician_id: input.physicianId,
      field_key: field.key,
      field_type: field.type,
      safety_type: field.safetyType ?? null,
      value_text: cols.valueText,
      value_num: cols.valueNum,
      value_date: cols.valueDate,
      value_json: cols.valueJson === null ? null : json(cols.valueJson),
      status: confirmed ? "confirmed" : "pending",
      ai_suggested: !confirmed,
      confidence: confirmed ? null : (meta?.confidence ?? 0),
      evidence: confirmed ? null : (meta?.evidence ?? null),
      confirmed_by: confirmed ? input.physicianId : null,
      confirmed_at: confirmed ? input.mode.at : null,
      created_at: input.mode.at,
      updated_at: input.mode.at,
    });
  }
  return rows;
}
