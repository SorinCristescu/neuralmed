// Record targets: which part of the Fișa medicală a form field feeds.
//
// A patient-filled form (pre-consultation intake, invitation link, kiosk) is
// stored as-is in tier2.intake_responses. A field bound to a record target is
// ALSO projected into the cumulative record (intake/server/declarations.ts) —
// always as a DECLARATION (source='patient_declared', unconfirmed) or, for
// identity and insurance, as a pending patient_proposed_update. Nothing a
// patient types ever becomes confirmed record on its own (§10.3); the
// physician confirms it from the "De la pacient" block.
//
// Allergies are not here: they are the `allergy` SAFETY type (safety-types.ts),
// because a declared allergy must reach prescribing before confirmation.
//
// Client-safe: the builder, the renderer, the values validator and the server
// projection all read this one registry, so they cannot disagree about a
// target's value shape.

import type { FormField } from "@/features/forms/schema";

export const RECORD_TARGETS = [
  "history.family",
  "history.personal_pathological",
  "history.personal_physiological",
  "history.surgical",
  "history.risk_factor",
  "history.immunisation",
  "medication",
  "supplement",
  "identity.first_name",
  "identity.family_name",
  "identity.cnp",
  "identity.date_of_birth",
  "identity.phone",
  "identity.email",
  "identity.sex",
  "identity.citizenship",
  "identity.id_doc_type",
  "identity.id_doc_number",
  "identity.address",
  "identity.address_line",
  "identity.address_city",
  "identity.address_county",
  "identity.family_doctor",
  "insurance.insured",
  "insurance.house_code",
  "insurance.category",
  "insurance.exemption_basis",
  "insurance.valid_from",
  "insurance.valid_to",
] as const;

export type RecordTarget = (typeof RECORD_TARGETS)[number];

export type HistoryCategory =
  | "family"
  | "personal_pathological"
  | "personal_physiological"
  | "surgical"
  | "risk_factor"
  | "immunisation";

export type RecordTerminology =
  | "condition"
  | "family_condition"
  | "risk_factor"
  | "immunisation";

type TargetSpec =
  /** A controlled-list picker: the value is codes and `free:` entries. */
  | {
      shape: "catalogue";
      label: string;
      terminology: RecordTerminology;
      category: HistoryCategory;
    }
  /** Free text, one item per line. */
  | {
      shape: "lines";
      label: string;
      into: "history" | "medication" | "supplement";
      category?: HistoryCategory;
    }
  /** One value, proposed as a change to identity / insurance. */
  | {
      shape: "value";
      label: string;
      group: "identity" | "insurance";
      column: string;
      /** Field types it binds to; text, textarea and select by default. */
      types?: FormField["type"][];
    };

const SPECS: Record<RecordTarget, TargetSpec> = {
  "history.family": {
    shape: "catalogue",
    label: "Antecedente heredo-colaterale",
    terminology: "family_condition",
    category: "family",
  },
  "history.personal_pathological": {
    shape: "catalogue",
    label: "Antecedente personale patologice",
    terminology: "condition",
    category: "personal_pathological",
  },
  "history.risk_factor": {
    shape: "catalogue",
    label: "Factori de risc",
    terminology: "risk_factor",
    category: "risk_factor",
  },
  "history.immunisation": {
    shape: "catalogue",
    label: "Imunizări",
    terminology: "immunisation",
    category: "immunisation",
  },
  "history.personal_physiological": {
    shape: "lines",
    label: "Antecedente personale fiziologice",
    into: "history",
    category: "personal_physiological",
  },
  "history.surgical": {
    shape: "lines",
    label: "Intervenții chirurgicale",
    into: "history",
    category: "surgical",
  },
  medication: { shape: "lines", label: "Medicație curentă", into: "medication" },
  supplement: { shape: "lines", label: "Suplimente", into: "supplement" },
  // Datele de identitate the patient corrects (spec #1, D12): proposed, and
  // applied whole once someone at the cabinet accepts.
  "identity.first_name": { shape: "value", label: "Prenume", group: "identity", column: "firstName", types: ["text"] },
  "identity.family_name": { shape: "value", label: "Nume", group: "identity", column: "familyName", types: ["text"] },
  "identity.cnp": { shape: "value", label: "CNP", group: "identity", column: "cnp", types: ["text"] },
  "identity.date_of_birth": {
    shape: "value",
    label: "Data nașterii",
    group: "identity",
    column: "dateOfBirth",
    types: ["date"],
  },
  "identity.phone": { shape: "value", label: "Telefon", group: "identity", column: "phone", types: ["text"] },
  "identity.email": { shape: "value", label: "Email", group: "identity", column: "email", types: ["text"] },
  "identity.sex": { shape: "value", label: "Sex", group: "identity", column: "sex" },
  "identity.citizenship": {
    shape: "value",
    label: "Cetățenie",
    group: "identity",
    column: "citizenship",
  },
  "identity.id_doc_type": {
    shape: "value",
    label: "Tip act de identitate",
    group: "identity",
    column: "idDocType",
  },
  "identity.id_doc_number": {
    shape: "value",
    label: "Serie și număr act",
    group: "identity",
    column: "idDocNumber",
  },
  "identity.address": { shape: "value", label: "Adresă", group: "identity", column: "address" },
  "identity.address_line": {
    shape: "value",
    label: "Adresă: stradă și număr",
    group: "identity",
    column: "addressLine",
  },
  "identity.address_city": { shape: "value", label: "Localitate", group: "identity", column: "addressCity" },
  "identity.address_county": { shape: "value", label: "Județ", group: "identity", column: "addressCounty" },
  "identity.family_doctor": {
    shape: "value",
    label: "Medic de familie",
    group: "identity",
    column: "familyDoctor",
  },
  "insurance.insured": {
    shape: "value",
    label: "Asigurat",
    group: "insurance",
    column: "insured",
  },
  "insurance.house_code": {
    shape: "value",
    label: "Casa de asigurări",
    group: "insurance",
    column: "houseCode",
  },
  "insurance.category": {
    shape: "value",
    label: "Categorie de asigurat",
    group: "insurance",
    column: "category",
  },
  "insurance.exemption_basis": {
    shape: "value",
    label: "Scutire de coplată",
    group: "insurance",
    column: "exemptionBasis",
  },
  "insurance.valid_from": {
    shape: "value",
    label: "Asigurat de la",
    group: "insurance",
    column: "validFrom",
    types: ["date"],
  },
  "insurance.valid_to": {
    shape: "value",
    label: "Asigurat până la",
    group: "insurance",
    column: "validTo",
    types: ["date"],
  },
};

export function recordTargetSpec(target: RecordTarget): TargetSpec {
  return SPECS[target];
}

export function recordTargetLabel(target: string): string {
  return SPECS[target as RecordTarget]?.label ?? target;
}

/** The base field types a target can be bound to. */
export function typesForTarget(target: RecordTarget): FormField["type"][] {
  const spec = SPECS[target];
  if (spec.shape === "catalogue") return ["multiselect"];
  if (spec.shape === "lines") return ["textarea"];
  return spec.types ?? ["text", "textarea", "select"];
}

/** Targets offerable in the builder for a field of this type. */
export function targetsForType(type: FormField["type"]): RecordTarget[] {
  return RECORD_TARGETS.filter((t) => typesForTarget(t).includes(type));
}

/** True when the field stores an array of codes rather than its base value. */
export function isCatalogueTarget(field: Pick<FormField, "recordTarget">): boolean {
  return !!field.recordTarget && SPECS[field.recordTarget].shape === "catalogue";
}

/** Shown under the input so the person filling it knows where it goes. */
export function recordTargetNotice(target: RecordTarget): string {
  const spec = SPECS[target];
  if (spec.shape === "lines") {
    return "Câte unul pe rând. Ajunge în fișa medicală după confirmarea medicului.";
  }
  if (spec.shape === "value") {
    return "Cabinetul verifică datele înainte de a actualiza fișa.";
  }
  return "Ajunge în fișa medicală după confirmarea medicului.";
}

/** The non-empty lines of a `lines` answer, trimmed and capped. */
export function splitLines(value: unknown, max = 30): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/\r?\n/)
    .map((l) => l.trim().slice(0, 300))
    .filter((l) => l.length > 0)
    .slice(0, max);
}
