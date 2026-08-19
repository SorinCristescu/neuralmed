import type { FormField } from "@/features/forms/schema";

// Pure builder logic (TASK-018): the typed palette and the field factory.
// UI-free so it unit-tests without dnd-kit.

export type PaletteItem = {
  id: string; // dnd source id, unique in the palette
  label: string;
  hint: string;
  type: FormField["type"];
  safetyType?: FormField["safetyType"];
};

// Base field types + the safety-typed entries (visually distinct in the
// palette; their enforced behavior is explained on the item and locked once
// placed — PRD § FormSchema safetyType).
export const PALETTE: PaletteItem[] = [
  { id: "text", label: "Text scurt", hint: "Un rând de text", type: "text" },
  { id: "textarea", label: "Text lung", hint: "Paragrafe libere", type: "textarea" },
  { id: "number", label: "Număr", hint: "Valoare numerică + unitate", type: "number" },
  { id: "scale", label: "Scară", hint: "Alegere 1–10", type: "scale" },
  { id: "checkbox", label: "Bifă", hint: "Da / nu", type: "checkbox" },
  { id: "select", label: "Alegere unică", hint: "O opțiune din listă", type: "select" },
  { id: "multiselect", label: "Alegeri multiple", hint: "Mai multe opțiuni", type: "multiselect" },
  { id: "date", label: "Dată", hint: "Selector calendar", type: "date" },
  { id: "section", label: "Secțiune", hint: "Titlu de grupare", type: "section" },
  {
    id: "safety-icd10",
    label: "Diagnostic ICD-10",
    hint: "Doar din nomenclator; AI propune termeni, niciodată coduri",
    type: "text",
    safetyType: "icd10",
  },
  {
    id: "safety-medication",
    label: "Medicație",
    hint: "Extrasă pe linii, fiecare confirmată individual",
    type: "textarea",
    safetyType: "medication",
  },
  {
    id: "safety-allergy",
    label: "Alergii",
    hint: "Listă controlată; afișate la prescriere",
    // The base type is irrelevant to the render — a catalogue safety type is
    // resolved by the registry before the base-type switch — but it must be a
    // legal FormField type, and multiselect matches the value shape (string[]).
    type: "multiselect",
    safetyType: "allergy",
  },
  {
    // Reinstated in W7 with the escalation routing behind it. It was withdrawn
    // in W0 (audit W0-1) because its hint — "Orice valoare pozitivă escaladează
    // către medic" — described a behaviour nothing in the product performed.
    //
    // ⚠️ The hint below is deliberately narrower than the old one: it says a
    // TASK is created for the treating physician, which is exactly what
    // server/escalate.ts does, and it promises no response time, because the
    // SLA is still an open decision (audit I-8).
    id: "safety-red-flag",
    label: "Semnal de alarmă",
    hint: "Un răspuns marcat creează o sarcină pentru medicul curant",
    // Checkbox is the shape the type was designed around — "marked" is its
    // natural reading. Any base type works: isMarkedAnswer handles them all.
    type: "checkbox",
    safetyType: "red_flag",
  },
];

const DEFAULT_LABELS: Record<FormField["type"], string> = {
  text: "Câmp text",
  textarea: "Text liber",
  number: "Valoare numerică",
  scale: "Scară",
  checkbox: "Bifă",
  select: "Alegere",
  multiselect: "Alegeri multiple",
  date: "Dată",
  section: "Secțiune nouă",
};

const SAFETY_LABELS: Record<NonNullable<FormField["safetyType"]>, string> = {
  icd10: "Diagnostic (ICD-10)",
  medication: "Medicație",
  allergy: "Alergii cunoscute",
  // Retained so stored schemas that carry it still render a label; not
  // offered in the palette (audit W0-1).
  red_flag: "Semnal de alarmă",
};

const SAFETY_KEY_BASE: Record<NonNullable<FormField["safetyType"]>, string> = {
  icd10: "diagnostic",
  medication: "medicatie",
  allergy: "alergii",
  red_flag: "semnal_alarma",
};

// Label → key suggestion (TASK-019): RO diacritics folded, snake_case,
// guaranteed to satisfy the contract's ^[a-z][a-z0-9_]*$ — "Tensiune
// arterială" → "tensiune_arteriala". Falls back to "camp" for labels with
// no usable characters.
const DIACRITICS: Record<string, string> = {
  ă: "a", â: "a", î: "i", ș: "s", ş: "s", ț: "t", ţ: "t",
};

export function suggestKey(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[ăâîșşțţ]/g, (c) => DIACRITICS[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_{2,}/g, "_");
  if (!slug) return "camp";
  return /^[a-z]/.test(slug) ? slug : `camp_${slug}`;
}

// snake_case key, unique against the existing set: camp_text, camp_text_2 …
export function uniqueKey(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}_${n}`;
    if (!existing.has(candidate)) return candidate;
  }
}

const KEY_BASE: Record<FormField["type"], string> = {
  text: "camp_text",
  textarea: "text_liber",
  number: "valoare",
  scale: "scara",
  checkbox: "bifa",
  select: "alegere",
  multiselect: "alegeri",
  date: "data",
  section: "sectiune",
};

// A freshly dropped field: structurally complete (labels, options where the
// type needs them) so the canvas and preview render it immediately; the
// property panel (TASK-019) refines it.
export function newField(item: PaletteItem, existingKeys: ReadonlySet<string>): FormField {
  const base = item.safetyType ? SAFETY_KEY_BASE[item.safetyType] : KEY_BASE[item.type];

  const field: FormField = {
    key: uniqueKey(base, existingKeys),
    label: item.safetyType ? SAFETY_LABELS[item.safetyType] : DEFAULT_LABELS[item.type],
    type: item.type,
    required: false,
    ...(item.safetyType ? { safetyType: item.safetyType } : {}),
  };

  if (item.type === "scale") {
    field.options = Array.from({ length: 10 }, (_, i) => ({
      value: String(i + 1),
      label: String(i + 1),
    }));
  } else if (item.type === "select" || item.type === "multiselect") {
    field.options = [
      { value: "optiunea_1", label: "Opțiunea 1" },
      { value: "optiunea_2", label: "Opțiunea 2" },
    ];
  }

  return field;
}
