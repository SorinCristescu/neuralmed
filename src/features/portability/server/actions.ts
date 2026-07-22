"use server";

import { z } from "zod";

import {
  grantAccess,
  linkAdditionalPractice,
  listForeignSummariesForContext,
  listGrants,
  listLinkedPractices,
  portabilityEnabled,
  revokeGrant,
  type ForeignSummary,
  type GrantView,
  type LinkedPractice,
} from "@/features/portability/server/portability";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Portability actions (W6). EVERYTHING here is gated on PORTABILITY_ENABLED
// — the feature ships dark until the docs/decisions/patient-portability.md
// checklist completes (counsel condition).

export type PortabilityView = {
  enabled: boolean;
  practices: LinkedPractice[];
  grants: GrantView[];
  practiceNames: Record<string, string>;
};

export async function getPortabilityView(): Promise<PortabilityView | null> {
  if (!portabilityEnabled()) return null;
  const ctx = await portalContextFromClerk();
  if (!ctx) return null;
  const [practices, grants] = await Promise.all([
    listLinkedPractices(ctx),
    listGrants(ctx),
  ]);
  const practiceNames: Record<string, string> = {};
  for (const p of practices) practiceNames[p.practiceId] = p.name;
  return { enabled: true, practices, grants, practiceNames };
}

const linkSchema = z.object({ cnp: z.string().regex(/^\d{13}$/) });

export async function linkPractice(input: z.infer<typeof linkSchema>) {
  if (!portabilityEnabled()) {
    return { ok: false as const, message: "Funcția nu este activă." };
  }
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "CNP-ul are 13 cifre." };
  }
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false as const, message: "Sesiune invalidă." };

  const result = await linkAdditionalPractice(ctx, parsed.data);
  if (!result.ok) {
    const messages = {
      rate_limited:
        "Prea multe încercări azi — reîncercați mâine sau contactați cabinetul.",
      no_candidate:
        "Nu există un alt cabinet cu datele dumneavoastră de contact.",
      cnp_mismatch: "CNP-ul nu corespunde. Verificați și reîncercați.",
    } as const;
    return { ok: false as const, message: messages[result.reason] };
  }
  return { ok: true as const };
}

const grantSchema = z.object({
  grantorPracticeId: z.uuid(),
  granteePracticeId: z.uuid(),
});

export async function createGrant(input: z.infer<typeof grantSchema>) {
  if (!portabilityEnabled()) {
    return { ok: false as const, message: "Funcția nu este activă." };
  }
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false as const, message: "Sesiune invalidă." };

  const result = await grantAccess(ctx, parsed.data);
  if (!result.ok) {
    return {
      ok: false as const,
      message: "Ambele cabinete trebuie să fie conectate contului dumneavoastră.",
    };
  }
  return { ok: true as const };
}

const revokeSchema = z.object({ grantId: z.uuid() });

export async function removeGrant(input: z.infer<typeof revokeSchema>) {
  if (!portabilityEnabled()) {
    return { ok: false as const, message: "Funcția nu este activă." };
  }
  const parsed = revokeSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false as const, message: "Sesiune invalidă." };
  const result = await revokeGrant(ctx, parsed.data);
  return result.ok
    ? { ok: true as const }
    : { ok: false as const, message: "Acordul nu a fost găsit." };
}

// Practice side (TASK-120): granted foreign summaries for a local patient.
const foreignSchema = z.object({ patientId: z.uuid() });

export async function getForeignSummaries(
  input: z.infer<typeof foreignSchema>,
): Promise<{ ok: true; summaries: ForeignSummary[] } | { ok: false }> {
  if (!portabilityEnabled()) return { ok: false };
  const parsed = foreignSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return { ok: false };
  return {
    ok: true,
    summaries: await listForeignSummariesForContext(ctx, parsed.data),
  };
}
