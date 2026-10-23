import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { registerPatient } from "@/features/patients/server/identity";
import { mergePatientsForContext } from "@/features/patients/server/merge";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #13 (spec #1, D16): Unirea fișelor. Personalul clinic joins two
// records of one person; everything the absorbed one had moves onto the Fișa
// principală — clinical and signed records included — in one transaction with
// a row in the merge log. Two valid CNPs, another cabinet, or a role outside
// Personalul clinic: refused, nothing changes.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });

let practiceId: string;
let physician: PracticeContext;
let reception: PracticeContext;
let elsewhere: PracticeContext;
let templateVersionId: string;
let visitTypeId: string;
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

async function cabinet(label: string) {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_merge_${label}_${randomUUID().slice(0, 10)}`, name: `Cabinet ${label}`, specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [d, r] = await db1
    .insert(members)
    .values([
      { practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: `Dr. ${label}` },
      { practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: `Recepție ${label}` },
    ])
    .returning({ id: members.id });
  return {
    practiceId: p.id,
    physician: { practiceId: p.id, memberId: d.id, isAdmin: false, clinicalRole: "physician" } as PracticeContext,
    reception: { practiceId: p.id, memberId: r.id, isAdmin: false, clinicalRole: "receptionist" } as PracticeContext,
  };
}

beforeAll(async () => {
  const a = await cabinet("a");
  practiceId = a.practiceId;
  physician = a.physician;
  reception = a.reception;
  elsewhere = (await cabinet("b")).physician;
  const [t] = await db1
    .insert(formTemplates)
    .values({ practiceId, kind: "clinical_note", name: "Notă unire", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [v] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: t.id, version: 1, schema: { title: "v1", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  templateVersionId = v.id;
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId, name: "Consultație", specialty: "cardiologie" })
    .returning({ id: visitTypes.id });
  visitTypeId = vt.id;
});

afterAll(async () => {
  await admin.end();
});

async function patient(ctx: PracticeContext, name: string, extra: { cnp?: string; dateOfBirth?: string } = {}) {
  const r = await registerPatient(ctx, { name, phone: phone(), ...extra }, { whenUnsure: "create" });
  if (r.kind !== "created") throw new Error(JSON.stringify(r));
  return r.id;
}

/** Every row anywhere — both tiers, found in the catalog — that still names this patient. */
async function rowsNaming(patientId: string): Promise<Record<string, number>> {
  const columns = await admin<{ tbl: string; col: string }[]>`
    select c.conrelid::regclass::text as tbl, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'tier2.patients'::regclass and c.conrelid <> c.confrelid
    union
    select format('%I.%I', table_schema, table_name), column_name
    from information_schema.columns
    where table_schema = 'tier1' and column_name = 'patient_ref'
      and (table_schema, table_name) in (
        select table_schema, table_name from information_schema.tables where table_type = 'BASE TABLE')
  `;
  const found: Record<string, number> = {};
  for (const { tbl, col } of columns) {
    // Names come from the catalog, not from input.
    const [{ n }] = (await admin.unsafe(`select count(*)::int as n from ${tbl} where "${col}" = $1`, [
      patientId,
    ])) as unknown as { n: number }[];
    if (n > 0) found[`${tbl}.${col}`] = n;
  }
  return found;
}

describe("Unirea fișelor", () => {
  it("moves everything onto the Fișa principală, signed records included, and logs it", async () => {
    const keep = await patient(physician, "Ioana Pop");
    const absorb = await patient(physician, "Ioana Pop-Marin", { cnp: "2900315123452" });
    const third = await patient(physician, "Ioana Popa");
    const fourth = await patient(physician, "Ioan Popa");

    // What the absorbed record holds: a signed note on a visit, a consent and
    // an allergy both records have, a proposal, Posibil duplicat pairs.
    const visitId = randomUUID();
    const noteId = randomUUID();
    await admin`
      insert into tier2.visits (id, practice_id, patient_id, physician_id, note_template_version_id, status)
      values (${visitId}, ${practiceId}, ${absorb}, ${physician.memberId}, ${templateVersionId}, 'confirmed')`;
    await admin`
      insert into tier2.notes (id, visit_id, practice_id, physician_id, patient_id, template_version_id, fields, confirmed_by)
      values (${noteId}, ${visitId}, ${practiceId}, ${physician.memberId}, ${absorb}, ${templateVersionId}, '{}'::jsonb, ${physician.memberId})`;
    for (const id of [keep, absorb]) {
      await admin`
        insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
        values (${id}, ${practiceId}, 'gdpr_contact', now(), 'paper')`;
      await admin`
        insert into tier2.patient_allergy (patient_id, practice_id, allergen_text, allergen_type, source)
        values (${id}, ${practiceId}, 'Penicilină', 'medication', 'physician')`;
    }
    await admin`
      insert into tier2.patient_proposed_update (patient_id, practice_id, target, payload, status)
      values (${absorb}, ${practiceId}, 'demographics', '{"email":"ioana@example.com"}'::jsonb, 'pending')`;
    for (const other of [keep, third]) {
      await admin`
        insert into tier2.patient_duplicates (practice_id, patient_a, patient_b, source, reason)
        values (${practiceId}, least(${absorb}::uuid, ${other}::uuid), greatest(${absorb}::uuid, ${other}::uuid), 'system', 'same-phone')`;
    }
    // «Nu sunt aceeași persoană» said of the absorbed record and a fourth
    // patient, while the kept record still has that pair open.
    await admin`
      insert into tier2.patient_duplicates (practice_id, patient_a, patient_b, source, reason, status, resolved_by, resolved_at)
      values (${practiceId}, least(${absorb}::uuid, ${fourth}::uuid), greatest(${absorb}::uuid, ${fourth}::uuid),
              'system', 'same-phone', 'rejected', ${physician.memberId}, now())`;
    await admin`
      insert into tier2.patient_duplicates (practice_id, patient_a, patient_b, source, reason)
      values (${practiceId}, least(${keep}::uuid, ${fourth}::uuid), greatest(${keep}::uuid, ${fourth}::uuid), 'system', 'same-phone')`;
    // tier1: an appointment, and the absorbed record's portal account with its cabinet link.
    const startsAt = new Date(Date.now() + 7 * 86_400_000);
    await admin`
      insert into tier1.appointments (practice_id, physician_id, visit_type_id, patient_ref, starts_at, ends_at, channel)
      values (${practiceId}, ${physician.memberId}, ${visitTypeId}, ${absorb}, ${startsAt}, ${new Date(startsAt.getTime() + 30 * 60_000)}, 'staff')`;
    const clerk = `user_portal_${randomUUID().slice(0, 10)}`;
    const [absorbedAccount] = await admin<{ id: string }[]>`
      update tier1.user_accounts set clerk_user_id = ${clerk}, contact_consent = true
      where patient_ref = ${absorb} returning id`;
    await admin`
      insert into tier1.user_account_links (account_id, practice_id, patient_ref)
      values (${absorbedAccount.id}, ${practiceId}, ${absorb})`;

    const result = await mergePatientsForContext(physician, {
      keepId: keep,
      absorbId: absorb,
      choices: { family_name: "absorb" },
      typedName: "ioana pop-marin",
    });
    expect(result).toMatchObject({ ok: true });

    // Nothing anywhere still names the absorbed record, and it is gone.
    expect(await rowsNaming(absorb)).toEqual({});
    expect(await admin`select 1 from tier2.patients where id = ${absorb}`).toHaveLength(0);

    const [kept] = await admin<{ full_name: string; cnp: string | null; cnp_valid: boolean | null }[]>`
      select full_name, cnp, cnp_valid from tier2.patients where id = ${keep}`;
    expect(kept).toEqual({ full_name: "Ioana Pop-Marin", cnp: "2900315123452", cnp_valid: true });
    expect((await admin`select patient_id from tier2.notes where id = ${noteId}`)[0].patient_id).toBe(keep);
    expect(await admin`select 1 from tier2.consents where patient_id = ${keep} and kind = 'gdpr_contact' and revoked_at is null`).toHaveLength(1);
    expect(await admin`select 1 from tier2.patient_allergy where patient_id = ${keep} and status = 'active'`).toHaveLength(1);
    expect(await admin`select 1 from tier2.patient_proposed_update where patient_id = ${keep} and status = 'pending'`).toHaveLength(1);
    expect(
      await admin`select 1 from tier2.patient_duplicates
                  where patient_a = least(${keep}::uuid, ${third}::uuid) and patient_b = greatest(${keep}::uuid, ${third}::uuid)`,
    ).toHaveLength(1);

    expect(
      await admin`select status from tier2.patient_duplicates
                  where patient_a = least(${keep}::uuid, ${fourth}::uuid) and patient_b = greatest(${keep}::uuid, ${fourth}::uuid)`,
    ).toEqual([{ status: "rejected" }]);
    expect(await admin`select 1 from tier1.appointments where patient_ref = ${keep}`).toHaveLength(1);
    const accounts = await admin<{ id: string; clerk_user_id: string | null; contact_consent: boolean }[]>`
      select id, clerk_user_id, contact_consent from tier1.user_accounts where patient_ref = ${keep}`;
    expect(accounts).toEqual([{ id: expect.any(String), clerk_user_id: clerk, contact_consent: true }]);
    expect(await admin`select patient_ref from tier1.user_account_links where account_id = ${accounts[0].id}`).toEqual([
      { patient_ref: keep },
    ]);

    const [log] = await admin<{ kept_patient_id: string; merged_by: string; absorbed: { full_name: string } }[]>`
      select kept_patient_id, merged_by, absorbed from tier2.patient_merges where absorbed_patient_id = ${absorb}`;
    expect(log).toMatchObject({ kept_patient_id: keep, merged_by: physician.memberId, absorbed: { full_name: "Ioana Pop-Marin" } });
  });

  it("the cabinet reads its merge log; another cabinet does not", async () => {
    const own = await runWithPracticeContext(physician, async (tx) =>
      (await tx.execute(sql`select count(*)::int as n from tier2.patient_merges`)) as unknown as { n: number }[],
    );
    expect(own[0].n).toBeGreaterThan(0);
    const other = await runWithPracticeContext(elsewhere, async (tx) =>
      (await tx.execute(sql`select count(*)::int as n from tier2.patient_merges where practice_id = ${practiceId}`)) as unknown as {
        n: number;
      }[],
    );
    expect(other[0].n).toBe(0);
  });
});

describe("refusals: nothing changes", () => {
  it("two different valid CNPs are two people", async () => {
    const keep = await patient(physician, "Mihai Dinu", { cnp: "1961118234561" });
    const absorb = await patient(physician, "Mihai Dinu");
    await admin`update tier2.patients set cnp = '1850705123454', cnp_valid = true where id = ${absorb}`;
    const result = await mergePatientsForContext(physician, { keepId: keep, absorbId: absorb, choices: {}, typedName: "Mihai Dinu" });
    expect(result).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(await admin`select 1 from tier2.patients where id = ${absorb}`).toHaveLength(1);
  });

  it("Recepția may not merge — not through the app, not through the database", async () => {
    const keep = await patient(physician, "Ana Vlad");
    const absorb = await patient(physician, "Ana Vlad");
    expect(await mergePatientsForContext(reception, { keepId: keep, absorbId: absorb, choices: {}, typedName: "Ana Vlad" })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    await expect(
      runWithPracticeContext(reception, (tx) =>
        tx.execute(sql`select tier2.merge_patients(${keep}::uuid, ${absorb}::uuid, '{}'::jsonb)`),
      ),
    ).rejects.toThrow();
    expect(await admin`select 1 from tier2.patients where id = ${absorb}`).toHaveLength(1);
  });

  it("a patient of another cabinet cannot be merged in", async () => {
    const keep = await patient(physician, "Radu Ene");
    const theirs = await patient(elsewhere, "Radu Ene");
    const result = await mergePatientsForContext(physician, { keepId: keep, absorbId: theirs, choices: {}, typedName: "Radu Ene" });
    expect(result.ok).toBe(false);
    expect(await admin`select 1 from tier2.patients where id = ${theirs}`).toHaveLength(1);
  });

  it("the name must be typed to confirm", async () => {
    const keep = await patient(physician, "Doru Matei");
    const absorb = await patient(physician, "Doru Matei");
    expect(await mergePatientsForContext(physician, { keepId: keep, absorbId: absorb, choices: {}, typedName: "Doru" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(await admin`select 1 from tier2.patients where id = ${absorb}`).toHaveLength(1);
  });

  it("a signed note stays immutable outside a merge", async () => {
    const owner = await patient(physician, "Petru Nistor");
    const other = await patient(physician, "Pavel Nistor");
    const visitId = randomUUID();
    const noteId = randomUUID();
    await admin`
      insert into tier2.visits (id, practice_id, patient_id, physician_id, note_template_version_id, status)
      values (${visitId}, ${practiceId}, ${owner}, ${physician.memberId}, ${templateVersionId}, 'confirmed')`;
    await admin`
      insert into tier2.notes (id, visit_id, practice_id, physician_id, patient_id, template_version_id, fields, confirmed_by)
      values (${noteId}, ${visitId}, ${practiceId}, ${physician.memberId}, ${owner}, ${templateVersionId}, '{}'::jsonb, ${physician.memberId})`;
    await expect(admin`update tier2.notes set patient_id = ${other} where id = ${noteId}`).rejects.toThrow(/immutable/);
  });
});
