import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #6 (spec #1, D18–D19): every member opens the patient list and
// Datele de identitate; Recepția and an admin without a clinical role never
// get a clinical datum, whichever read they call. The physician gets all.
// One table drives every read, for every role.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { getPatient, listPatients } = await import("@/features/patients/server/actions");
const { getMedicalRecordForContext, getPatientIdentityForContext } = await import(
  "@/features/patients/server/medical-record"
);
const { listLabDocuments, listPatientLabResults } = await import("@/features/lab/server/actions");
const {
  getDraft,
  getManualForm,
  getPreVisitBrief,
  getRecordingPlayback,
  getRecordingState,
  getReview,
  getReviewQueue,
} = await import("@/features/scribe/server/actions");
const { listDocumentOptions, listReferrals, previewDocument } = await import(
  "@/features/documents/server/actions"
);
const { getCnasSubmission } = await import("@/features/cnas/server/actions");
const { listAllergiesForPrescribing } = await import("@/features/patients/server/allergies");
const { createSystemTask, listOpenTasksForContext } = await import("@/features/tasks/server/tasks");
const { getFollowupTemplates } = await import("@/features/followup/server/actions");
const { registerPatient } = await import("@/features/patients/server/identity");

type Role = "physician" | "receptionist" | "pureAdmin";
const ctxs = {} as Record<Role, PracticeContext>;
let patientId = "";

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_roles6_${randomUUID().slice(0, 12)}`, name: "Cabinet Roluri Fișă", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const add = async (role: "physician" | "receptionist" | "none", isAdmin: boolean) =>
    (
      await db1
        .insert(members)
        .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, isAdmin, displayName: role })
        .returning({ id: members.id })
    )[0].id;
  ctxs.physician = { practiceId: p.id, memberId: await add("physician", false), isAdmin: false, clinicalRole: "physician" };
  ctxs.receptionist = { practiceId: p.id, memberId: await add("receptionist", false), isAdmin: false, clinicalRole: "receptionist" };
  ctxs.pureAdmin = { practiceId: p.id, memberId: await add("none", true), isAdmin: true, clinicalRole: "none" };

  const created = await registerPatient(
    ctxs.physician,
    { name: "Irina Tudor", firstName: "Irina", familyName: "Tudor", phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}` },
    { whenUnsure: "create" },
  );
  if (created.kind !== "created") throw new Error("setup");
  patientId = created.id;

  // Identity the reception may see, and clinical data it must not.
  await runWithPracticeContext(ctxs.physician, async (tx) => {
    await tx.execute(sql`
      update tier2.patients set address_line = 'Str. Lalelor 4', address_city = 'Cluj-Napoca'
      where id = ${patientId}
    `);
    await tx.execute(sql`
      insert into tier2.patient_insurance (patient_id, practice_id, insured, house_code, exemption_basis)
      values (${patientId}, ${p.id}, true, 'CJ', 'diabet zaharat tip 1')
    `);
    await tx.execute(sql`
      insert into tier2.patient_allergy
        (patient_id, practice_id, allergen_text, allergen_type, status, confirmed_at, confirmed_by)
      values (${patientId}, ${p.id}, 'Penicilină', 'medication', 'active', now(), ${ctxs.physician.memberId})
    `);
  });
});

const as = (role: Role) => {
  state.ctx = ctxs[role];
};

type Read = () => Promise<unknown>;
const visitId = randomUUID();

/**
 * Every server read that returns Date clinice. Recepția and an admin without
 * a role are refused (no data, or a FORBIDDEN failure); the physician is let
 * through (data, or a "not found" for the made-up visit — never FORBIDDEN).
 */
const CLINICAL_READS: [string, Read][] = [
  ["listPatientLabResults", () => listPatientLabResults({ patientId })],
  ["listLabDocuments", () => listLabDocuments({ patientId })],
  ["getPreVisitBrief", () => getPreVisitBrief({ patientId })],
  ["getReviewQueue", () => getReviewQueue()],
  ["getReview", () => getReview({ visitId })],
  ["getDraft", () => getDraft({ visitId })],
  ["getManualForm", () => getManualForm({ visitId })],
  ["getRecordingState", () => getRecordingState({ visitId })],
  ["getRecordingPlayback", () => getRecordingPlayback({ visitId })],
  ["listReferrals", () => listReferrals({ visitId })],
  ["previewDocument", () => previewDocument({ visitId, kind: "scrisoare_medicala" })],
  ["listDocumentOptions", () => listDocumentOptions()],
  ["getFollowupTemplates", () => getFollowupTemplates()],
];

const refused = (r: unknown) => {
  if (r === null || r === undefined) return true;
  const o = r as {
    ok?: boolean;
    error?: { code?: string } | string;
    data?: { isPhysician?: boolean; items?: unknown[] };
  };
  // getReviewQueue answers a non-physician with an empty queue, read from nowhere.
  if (o.ok === true && o.data?.isPhysician === false) return (o.data.items ?? []).length === 0;
  return o.ok === false && (typeof o.error !== "object" || o.error?.code === "FORBIDDEN");
};
const forbidden = (r: unknown) => {
  const o = r as { ok?: boolean; error?: { code?: string } | string } | null;
  return !!o && o.ok === false && (typeof o.error === "string" || o.error?.code === "FORBIDDEN");
};

describe("patient record by role", () => {
  it.each(["physician", "receptionist", "pureAdmin"] as const)("%s sees the patient list", async (role) => {
    as(role);
    const list = await listPatients({ q: "Tudor" });
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.data.patients.map((r) => r.id)).toContain(patientId);
  });

  it.each(["receptionist", "pureAdmin"] as const)(
    "%s opens the record with identity only: no consents, no consultations",
    async (role) => {
      as(role);
      const record = await getPatient({ id: patientId });
      expect(record.ok).toBe(true);
      if (!record.ok) return;
      expect(record.data.patient.fullName).toBe("Irina Tudor");
      expect(record.data.consents).toEqual([]);
      expect(record.data.visits).toEqual([]);
    },
  );

  it.each(["receptionist", "pureAdmin"] as const)(
    "%s sees the address and insurance, never the exemption basis",
    async (role) => {
      const identity = await getPatientIdentityForContext(ctxs[role], patientId);
      expect(identity.identity.address).toContain("Str. Lalelor 4");
      expect(identity.insurance?.insured).toBe(true);
      expect(identity.insurance?.exemptionBasis).toBeNull();
      expect(JSON.stringify(identity)).not.toMatch(/diabet|Penicilin/i);
    },
  );

  it.each(["receptionist", "pureAdmin"] as const)("%s is refused every clinical read", async (role) => {
    as(role);
    for (const [name, read] of CLINICAL_READS) {
      expect(refused(await read()), name).toBe(true);
    }
    expect(await getCnasSubmission(randomUUID()), "getCnasSubmission").toBeNull();
  });

  it("the physician gets every clinical read and the whole record", async () => {
    as("physician");
    for (const [name, read] of CLINICAL_READS) {
      expect(forbidden(await read()), name).toBe(false);
    }
    const record = await getMedicalRecordForContext(ctxs.physician, patientId);
    expect(record.insurance?.exemptionBasis).toBe("diabet zaharat tip 1");
    expect(record.identity.address).toContain("Str. Lalelor 4");
    const allergies = await listAllergiesForPrescribing(ctxs.physician, patientId);
    expect(allergies.map((a) => a.allergenText)).toContain("Penicilină");
  });

  it("an admin without a role sees an urgency task without the patient's symptom keyword", async () => {
    await createSystemTask({
      practiceId: ctxs.pureAdmin.practiceId,
      assigneeRole: "assistant",
      source: "urgency_triage",
      detail: { matched: "durere în piept", patientPhone: "+40700000999" },
      patientId,
    });
    const tasks = await listOpenTasksForContext(ctxs.pureAdmin);
    const triage = tasks.find((t) => t.source === "urgency_triage");
    expect(triage).toBeTruthy();
    expect(JSON.stringify(triage?.detail)).not.toContain("durere");
  });
});
