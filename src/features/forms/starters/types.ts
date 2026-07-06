import type { FormKind } from "@/features/forms/guard";
import type { FormSchema } from "@/features/forms/schema";

// Starter template shape (FR-005). Every starter lands as a DRAFT the
// practice reviews and publishes — never auto-published.
export type Starter = {
  kind: FormKind;
  name: string;
  schema: FormSchema;
};
