"use server";

import {
  loadIntakeForm as loadIntakeFormCore,
  submitIntake as submitIntakeCore,
  type IntakeLoad,
  type IntakeSubmit,
} from "@/features/intake/server/tokens";

// Client/page-facing intake actions. Thin "use server" wrappers over the plain
// core in tokens.ts — the core also holds server-internal helpers
// (createIntakeToken, pendingIntakeUrl) used by the reception/reminder paths,
// which import tokens.ts directly (a "use server" module must export only
// async functions, and server-to-server imports of it are avoided).
export type { IntakeLoad, IntakeSubmit } from "@/features/intake/server/tokens";

export async function loadIntakeForm(token: string): Promise<IntakeLoad> {
  return loadIntakeFormCore(token);
}

export async function submitIntake(
  token: string,
  values: unknown,
): Promise<IntakeSubmit> {
  return submitIntakeCore(token, values);
}
