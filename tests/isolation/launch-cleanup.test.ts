import { randomUUID } from "node:crypto";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runLaunchCleanup } from "@/features/patients/server/launch-cleanup-run";

// Curățarea la lansare (#16) against a real database: a dry run writes
// nothing, the real run brings one cabinet's old data up to the new rules
// without merging anyone, and a second run has nothing left to do.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });

const cabinet = randomUUID();
const scope = { practiceIds: [cabinet] };
const ids = {
  maria: randomUUID(),
  mariaByPhone: randomUUID(),
  noNumber: randomUUID(),
  withCnp: randomUUID(),
  twinA: randomUUID(),
  twinB: randomUUID(),
  child: randomUUID(),
  thread: randomUUID(),
};
// Checksum-valid (src/lib/cnp.ts), in a fake county range.
const CNP = "1900101800010";

async function patient(id: string, row: { full_name: string; phone: string | null; date_of_birth?: string; cnp?: string; legal_guardian?: object }) {
  await admin`
    insert into tier2.patients (id, full_name, phone, date_of_birth, cnp, legal_guardian, created_by_practice_id)
    values (${id}, ${row.full_name}, ${row.phone}, ${row.date_of_birth ?? null}, ${row.cnp ?? null},
            ${row.legal_guardian ? admin.json(row.legal_guardian as never) : null}, ${cabinet})`;
}

const read = async () => ({
  patients: Object.fromEntries(
    (
      await admin<{ id: string; phone: string | null; guardian_phone: string | null; cnp_valid: boolean | null }[]>`
        select id, phone, legal_guardian ->> 'phone' as guardian_phone, cnp_valid
        from tier2.patients where created_by_practice_id = ${cabinet}`
    ).map((r) => [r.id, r]),
  ),
  links: (await admin<{ patient_id: string }[]>`select patient_id from tier2.practice_patient where practice_id = ${cabinet}`).map((r) => r.patient_id),
  pairs: await admin<{ patient_a: string; patient_b: string; status: string; source: string; reason: string | null }[]>`
    select patient_a, patient_b, status, source, reason from tier2.patient_duplicates where practice_id = ${cabinet}`,
  thread: (await admin<{ patient_phone: string }[]>`select patient_phone from tier2.conversations where id = ${ids.thread}`)[0].patient_phone,
});

describe("Curățarea la lansare (#16)", () => {
  let before: Awaited<ReturnType<typeof read>>;

  beforeAll(async () => {
    await patient(ids.maria, { full_name: "Maria Popescu", phone: "0722 333 444" });
    await patient(ids.mariaByPhone, { full_name: "Popescu Maria", phone: "+40722333444" });
    await patient(ids.noNumber, { full_name: "Fără Număr", phone: "nu are" });
    await patient(ids.withCnp, { full_name: "Ion Cnp", phone: null, cnp: CNP, date_of_birth: "1990-01-01" });
    await patient(ids.twinA, { full_name: "Ana Rus", phone: null, date_of_birth: "2015-05-05" });
    await patient(ids.twinB, { full_name: "Ana Rus", phone: null, date_of_birth: "2015-05-05" });
    await patient(ids.child, {
      full_name: "Tudor Mic",
      phone: null,
      date_of_birth: "2019-01-01",
      legal_guardian: { name: "Elena Mic", relation: "mamă", phone: "0744 555 666" },
    });
    // One patient already linked; the twins already judged not to be one person.
    await admin`insert into tier2.practice_patient (practice_id, patient_id) values (${cabinet}, ${ids.withCnp})`;
    const [a, b] = [ids.twinA, ids.twinB].sort();
    await admin`
      insert into tier2.patient_duplicates (practice_id, patient_a, patient_b, source, reason, status, resolved_at)
      values (${cabinet}, ${a}, ${b}, 'system', 'same-name-dob', 'rejected', now())`;
    await admin`
      insert into tier2.conversations (id, practice_id, patient_phone, channel)
      values (${ids.thread}, ${cabinet}, '0722333444', 'whatsapp')`;
    before = await read();
  });

  afterAll(async () => {
    await admin.end();
  });

  it("a dry run reports and writes nothing", async () => {
    const plan = await runLaunchCleanup(admin, { apply: false, scope });
    expect(plan.phoneFixes.length).toBeGreaterThan(0);
    expect(plan.linksToAdd.length).toBe(6);
    expect(await read()).toEqual(before);
  });

  it("the real run normalises phones, links every patient, marks the CNP and flags the pair", async () => {
    const plan = await runLaunchCleanup(admin, { apply: true, scope });
    expect(plan.unreadablePhones).toEqual([{ table: "patients", id: ids.noNumber, phone: "nu are" }]);
    const after = await read();
    expect(after.patients[ids.maria].phone).toBe("+40722333444");
    expect(after.patients[ids.noNumber].phone).toBe("nu are");
    expect(after.patients[ids.child].guardian_phone).toBe("+40744555666");
    expect(after.patients[ids.withCnp].cnp_valid).toBe(true);
    expect(after.thread).toBe("+40722333444");
    expect(after.links.sort()).toEqual(Object.values(ids).filter((i) => i !== ids.thread).sort());
    const [a, b] = [ids.maria, ids.mariaByPhone].sort();
    expect(after.pairs).toContainEqual({ patient_a: a, patient_b: b, status: "open", source: "system", reason: "same-phone" });
    // The twins stay rejected; nobody is merged.
    expect(after.pairs.filter((p) => p.status === "rejected")).toHaveLength(1);
    expect(Object.keys(after.patients)).toHaveLength(7);
  });

  it("a second run has nothing left to do", async () => {
    const plan = await runLaunchCleanup(admin, { apply: true, scope });
    expect(plan.phoneFixes).toEqual([]);
    expect(plan.linksToAdd).toEqual([]);
    expect(plan.cnpToMarkValid).toEqual([]);
    expect(plan.pairsToFlag).toEqual([]);
  });
});
