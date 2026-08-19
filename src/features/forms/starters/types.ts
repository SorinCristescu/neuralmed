import type { FormKind } from "@/features/forms/guard";
import type { FormSchema } from "@/features/forms/schema";

// Starter template shape (FR-005). Every starter lands as a DRAFT the
// practice reviews and publishes — never auto-published.
export type Starter = {
  kind: FormKind;
  name: string;
  /**
   * tier1.specialty.code (W6). Present on specialty clinical notes so the
   * builder can offer a physician the templates for THEIR specialty first.
   *
   * ⚠️ It orders and groups the catalogue; it never restricts it. §6 of the
   * spec is explicit that competences and specialties drive which templates
   * are OFFERED, never which are allowed — a physician may adopt any template,
   * and filtering one out of the list would quietly become a permission check
   * nobody wrote down.
   */
  specialty?: string;
  schema: FormSchema;
};
