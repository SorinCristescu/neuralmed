import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { declareSupplement } from "@/features/portal/server/declarations";
import { listPortalFamily, patientIsAtPractice } from "@/features/portal/server/practices";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPatientContext,
  runWithPatientContext,
  runWithPracticeContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, practices } from "@/lib/db/tier1/schema";

// Ticket #82 (spec #66): one Cont de pacient, several Pacienți. The account
// holder and their Persoane în grijă are listed together, each with the
// cabinets they attend; every portal read and write is checked to belong to
// the account, and to that Pacient's cabinet.

// Links in care are written by the system (#83, #84), never by a portal
// request: the test writes them as the database owner.
const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const account = (tel: string): PatientPortalContext => ({
  clerkUserId: `user_family_${randomUUID().slice(0, 12)}`,
  phoneHash: sha256(tel),
  phone: tel,
});

async function cabinet(name: string) {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_fam_${randomUUID().slice(0, 12)}`, name, specialty: "pediatrie" })
    .returning({ id: practices.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: randomUUID(), isAdmin: false, clinicalRole: "physician" };
  return ctx;
}

async function patient(at: PracticeContext, fullName: string, tel: string | null) {
  const id = randomUUID();
  await runWithPracticeContext(at, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${id}, ${fullName}, ${tel}, ${at.practiceId})
    `),
  );
  return id;
}

const linkInCare = (ctx: PatientPortalContext, patientId: string) =>
  admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
        values (${ctx.clerkUserId}, ${patientId}, 'care', 'staff')`;

const opened = (ctx: PatientPortalContext, patientId?: string) =>
  runWithAuditedPatientContext(ctx, { action: "portal.read", resourceTable: "tier2.patients" }, async (_tx, p) => p, undefined, { patientId });

let cardio: PracticeContext;
let pediatrie: PracticeContext;
let parentPhone: string;
let parent: PatientPortalContext;
let parentId: string;
let childId: string;

beforeAll(async () => {
  cardio = await cabinet("Cardio Familie");
  pediatrie = await cabinet("Pediatrie Familie");
  parentPhone = phone();
  parentId = await patient(cardio, "Ana Familie", parentPhone);
  childId = await patient(pediatrie, "Matei Familie", null);
  parent = account(parentPhone);
  // First sign-in binds the holder's own record; then a cabinet links the child.
  expect((await opened(parent))?.id).toBe(parentId);
  await linkInCare(parent, childId);

  // A visit for the child, so the record has something only the child's cabinet holds.
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: pediatrie.practiceId, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  await runWithPracticeContext(pediatrie, (tx) =>
    tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${pediatrie.practiceId}, ${pediatrie.memberId}, ${childId}, ${ver.id}, 'confirmed', now())
    `),
  );
});

describe("one account, several Pacienți (#82)", () => {
  it("lists the holder first, then the Persoană în grijă, each with their own cabinets", async () => {
    const family = await listPortalFamily(parent);
    expect(family.map((p) => [p.fullName, p.relation, p.practices.map((c) => c.name)])).toEqual([
      ["Ana Familie", "self", ["Cardio Familie"]],
      ["Matei Familie", "care", ["Pediatrie Familie"]],
    ]);
  });

  it("records the bind as the holder's own link", async () => {
    const links = await runWithPatientContext(parent, (tx) =>
      tx.execute(sql`select patient_id, relation from tier2.patient_account_link order by relation desc`),
    );
    expect(links).toEqual([
      { patient_id: parentId, relation: "self" },
      { patient_id: childId, relation: "care" },
    ]);
  });

  it("opens the child's record, and only the child's visits", async () => {
    const visits = await runWithAuditedPatientContext(
      parent,
      { action: "portal.read", resourceTable: "tier2.visits" },
      async (tx, p) => (await tx.execute(sql`select practice_id from tier2.visits where patient_id = ${p.id}`)) as unknown as { practice_id: string }[],
      undefined,
      { patientId: childId },
    );
    expect(visits?.map((v) => v.practice_id)).toEqual([pediatrie.practiceId]);
  });

  it("refuses another account asking for the same child", async () => {
    const stranger = account(phone());
    expect(await opened(stranger, childId)).toBeNull();
    const seen = await runWithPatientContext(stranger, (tx) => tx.execute(sql`select id from tier2.patients where id = ${childId}`));
    expect(seen).toHaveLength(0);
  });

  it("writes a declaration for the child at the child's cabinet, never at another", async () => {
    expect(await patientIsAtPractice(parent, pediatrie.practiceId, childId)).toBe(true);
    expect(await patientIsAtPractice(parent, cardio.practiceId, childId)).toBe(false);
    // The holder is not a patient of the child's cabinet.
    expect(await patientIsAtPractice(parent, pediatrie.practiceId)).toBe(false);

    const ok = await declareSupplement(parent, { patientId: childId, practiceId: pediatrie.practiceId, name: "Vitamina D" });
    expect(ok.ok).toBe(true);
    // The RLS belt (0073) holds even if the action layer were skipped.
    const refused = await declareSupplement(parent, { patientId: childId, practiceId: cardio.practiceId, name: "Vitamina D" });
    expect(refused.ok).toBe(false);
  });

  it("never binds a Persoană în grijă as the account's own record", async () => {
    // A parent with no record of their own, whose child is on the parent's phone.
    const tel = phone();
    const kid = await patient(pediatrie, "Ioana Familie", tel);
    const carer = account(tel);
    await linkInCare(carer, kid);

    const p = await opened(carer);
    expect(p).toMatchObject({ id: kid, relation: "care" });
    const [row] = await admin`select clerk_user_id from tier2.patients where id = ${kid}`;
    expect(row.clerk_user_id).toBeNull();
  });
});
