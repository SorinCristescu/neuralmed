import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// #46: a consent the cabinet records on paper (or out loud) says who signed
// it — the patient, or a minor's Aparținător in their name.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { createPatient, grantConsent } = await import("@/features/patients/server/actions");

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `pacient.${randomUUID().slice(0, 8)}@example.ro`;
let assistant: PracticeContext;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_signer_${randomUUID().slice(0, 12)}`, name: "Cabinet semnatar", specialty: "medicina_familie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "assistant", displayName: "Asistentă" })
    .returning({ id: members.id });
  // Recording a consent is clinical work (requirePatientAccess): an assistant.
  assistant = { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "assistant" };
  state.ctx = assistant;
});

async function signer(patientId: string) {
  return runWithPracticeContext(assistant, async (tx) =>
    (await tx.execute(sql`
      select signed_by, signer_name, signer_relation from tier2.consents where patient_id = ${patientId}
    `)) as unknown as { signed_by: string; signer_name: string | null; signer_relation: string | null }[],
  );
}

describe("a paper consent records who signed (#46)", () => {
  it("a minor's: the Aparținător, named, with their relation", async () => {
    const tel = phone();
    const created = await createPatient({
      email: mail(),
      firstName: "Tudor",
      familyName: "Semnat",
      phone: tel,
      dateOfBirth: "2019-09-17",
      guardian: { name: "Raluca Semnat", relation: "mamă", phone: tel },
    });
    if (!created.ok) throw new Error(JSON.stringify(created));
    const granted = await grantConsent({ patientId: created.data.id, kind: "gdpr_contact", method: "paper" });
    expect(granted.ok).toBe(true);
    expect(await signer(created.data.id)).toEqual([
      { signed_by: "guardian", signer_name: "Raluca Semnat", signer_relation: "mamă" },
    ]);
  });

  it("an adult's: the patient", async () => {
    const created = await createPatient({ email: mail(), firstName: "Ioana", familyName: "Semnat", phone: phone() });
    if (!created.ok) throw new Error(JSON.stringify(created));
    expect((await grantConsent({ patientId: created.data.id, kind: "gdpr_contact", method: "verbal" })).ok).toBe(true);
    expect(await signer(created.data.id)).toEqual([{ signed_by: "patient", signer_name: null, signer_relation: null }]);
  });
});
