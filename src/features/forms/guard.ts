import type { MemberCaps } from "@/lib/auth/capabilities";

// Template kinds and who may create/edit/publish them (TASK-016 role guard):
// physicians manage every kind; admins only the non-clinical ones (consent,
// admin_doc — practice paperwork, not extraction contracts for clinical
// content); assistants manage none. Reads are open to all members. Clerk
// permissions gate the UI; this guard is the server-side floor.
export const FORM_KINDS = [
  "clinical_note",
  "previsit_intake",
  "followup",
  "consent",
  "admin_doc",
  // Documents the physician ISSUES (scrisoare medicală, adeverință, bilet de
  // trimitere…) — clinical, so physician-managed like clinical_note (0080).
  "medical_document",
] as const;
export type FormKind = (typeof FORM_KINDS)[number];

const NON_CLINICAL_KINDS: ReadonlySet<FormKind> = new Set([
  "consent",
  "admin_doc",
]);

export function canManageKind(caps: MemberCaps, kind: FormKind): boolean {
  if (caps.clinicalRole === "physician") return true;
  if (caps.isAdmin) return NON_CLINICAL_KINDS.has(kind);
  return false;
}
