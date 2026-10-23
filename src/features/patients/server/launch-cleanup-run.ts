import type { Sql } from "postgres";

import { planLaunchCleanup, type CleanupPlan, type CleanupSnapshot, type PhoneTable } from "@/features/patients/launch-cleanup";

// Curățarea la lansare (#16): read the snapshot, plan, and with `apply` write
// the plan in ONE transaction. Runs on the admin connection (the script, the
// isolation test): it reads every cabinet at once, which no practice context
// can, so it never runs inside the app: no server-only import (the script
// runs under tsx), and nothing in src/ imports it. Running it twice changes
// nothing the second time.

/** The other stored phone numbers: where they live. */
const PHONE_COLUMN: Record<PhoneTable, { table: string; column: string }> = {
  conversations: { table: "tier2.conversations", column: "patient_phone" },
  patient_invitation: { table: "tier2.patient_invitation", column: "phone" },
  user_accounts: { table: "tier1.user_accounts", column: "phone" },
};

const iso = (v: Date | string | null): string | null => (v === null ? null : new Date(v).toISOString());

/** Only these cabinets (the tests, or one cabinet at a time); all when absent. */
export type CleanupScope = { practiceIds: string[] } | null;

export async function readCleanupSnapshot(sql: Sql, scope: CleanupScope = null): Promise<CleanupSnapshot> {
  const only = (column: string) => (scope ? sql`and ${sql(column)} in ${sql(scope.practiceIds)}` : sql``);
  const [patients, links, pairs, conversations, invitations, accounts] = await Promise.all([
    sql<
      {
        id: string;
        practice_id: string;
        full_name: string;
        phone: string | null;
        guardian_phone: string | null;
        date_of_birth: string | null;
        cnp: string | null;
        cnp_valid: boolean | null;
        created_at: Date;
        first_seen_at: Date | null;
      }[]
    >`
      select p.id, p.created_by_practice_id as practice_id, p.full_name, p.phone,
             p.legal_guardian ->> 'phone' as guardian_phone,
             p.date_of_birth::text as date_of_birth, p.cnp, p.cnp_valid, p.created_at,
             least(
               (select min(coalesce(v.started_at, v.created_at)) from tier2.visits v
                 where v.patient_id = p.id and v.practice_id = p.created_by_practice_id),
               (select min(a.starts_at) from tier1.appointments a
                 where a.patient_ref = p.id and a.practice_id = p.created_by_practice_id)
             ) as first_seen_at
      from tier2.patients p
      where true ${only("p.created_by_practice_id")}
      order by p.created_at, p.id
    `,
    sql<{ patient_id: string; practice_id: string }[]>`
      select patient_id, practice_id from tier2.practice_patient where true ${only("practice_id")}`,
    sql<{ practice_id: string; patient_a: string; patient_b: string }[]>`
      select practice_id, patient_a, patient_b from tier2.patient_duplicates where true ${only("practice_id")}`,
    sql<{ id: string; phone: string; scope: string }[]>`
      select id, patient_phone as phone, practice_id || '|' || channel as scope
      from tier2.conversations where patient_phone is not null ${only("practice_id")} order by created_at, id`,
    sql<{ id: string; phone: string }[]>`
      select id, phone from tier2.patient_invitation where phone is not null ${only("practice_id")} order by created_at, id`,
    sql<{ id: string; phone: string }[]>`
      select a.id, a.phone from tier1.user_accounts a
      where a.phone is not null
        ${scope ? sql`and a.patient_ref in (select id from tier2.patients where created_by_practice_id in ${sql(scope.practiceIds)})` : sql``}
      order by a.created_at, a.id`,
  ]);
  return {
    patients: patients.map((p) => ({
      id: p.id,
      practiceId: p.practice_id,
      fullName: p.full_name,
      phone: p.phone,
      guardianPhone: p.guardian_phone,
      dateOfBirth: p.date_of_birth,
      cnp: p.cnp,
      cnpValid: p.cnp_valid,
      createdAt: iso(p.created_at)!,
      firstSeenAt: iso(p.first_seen_at),
    })),
    links: links.map((l) => ({ patientId: l.patient_id, practiceId: l.practice_id })),
    pairs: pairs.map((x) => ({ practiceId: x.practice_id, a: x.patient_a, b: x.patient_b })),
    phones: [
      ...conversations.map((r) => ({ table: "conversations" as const, id: r.id, phone: r.phone, scope: r.scope })),
      ...invitations.map((r) => ({ table: "patient_invitation" as const, id: r.id, phone: r.phone, scope: null })),
      ...accounts.map((r) => ({ table: "user_accounts" as const, id: r.id, phone: r.phone, scope: null })),
    ],
  };
}

/** Writes the plan, all or nothing. Each write re-checks the old value. */
export async function writeCleanupPlan(sql: Sql, plan: CleanupPlan): Promise<void> {
  await sql.begin(async (tx) => {
    for (const f of plan.phoneFixes) {
      if (f.table === "patients") {
        await tx`update tier2.patients set phone = ${f.to} where id = ${f.id} and phone = ${f.from}`;
      } else if (f.table === "patients.guardian") {
        await tx`
          update tier2.patients set legal_guardian = jsonb_set(legal_guardian, '{phone}', to_jsonb(${f.to}::text))
          where id = ${f.id} and legal_guardian ->> 'phone' = ${f.from}`;
      } else {
        const { table, column } = PHONE_COLUMN[f.table];
        await tx`update ${tx(table)} set ${tx(column)} = ${f.to} where id = ${f.id} and ${tx(column)} = ${f.from}`;
      }
    }
    for (const l of plan.linksToAdd) {
      await tx`
        insert into tier2.practice_patient (practice_id, patient_id, first_seen_at, status)
        values (${l.practiceId}, ${l.patientId}, ${l.firstSeenAt}, 'active')
        on conflict (practice_id, patient_id) do nothing`;
    }
    if (plan.cnpToMarkValid.length > 0) {
      await tx`update tier2.patients set cnp_valid = true where id in ${tx(plan.cnpToMarkValid)}`;
    }
    for (const x of plan.pairsToFlag) {
      await tx`
        insert into tier2.patient_duplicates (practice_id, patient_a, patient_b, source, reason)
        values (${x.practiceId}, ${x.a}, ${x.b}, 'system', ${x.reason})
        on conflict (practice_id, patient_a, patient_b) do nothing`;
    }
  });
}

export async function runLaunchCleanup(sql: Sql, opts: { apply: boolean; scope?: CleanupScope }): Promise<CleanupPlan> {
  // A dry run reads in a read-only transaction: the database itself refuses
  // any write, so a dry run on production can only ever read.
  const snapshot = opts.apply
    ? await readCleanupSnapshot(sql, opts.scope ?? null)
    : await sql.begin("read only", (tx) => readCleanupSnapshot(tx as unknown as Sql, opts.scope ?? null));
  const plan = planLaunchCleanup(snapshot);
  if (opts.apply) await writeCleanupPlan(sql, plan);
  return plan;
}

/** Enough to find the row, not enough to read the number off the screen. */
const maskPhone = (phone: string) => (phone.length <= 4 ? "•••" : `${phone.slice(0, 3)}•••${phone.slice(-3)}`);
const maskCnp = (cnp: string) => `${cnp.slice(0, 1)}••••••••••${cnp.slice(-2)}`;

/** The plan as a person reads it before saying yes (Romanian, as the team works). */
export function cleanupReport(plan: CleanupPlan, opts: { apply: boolean }): string {
  const lines: string[] = [];
  const section = (title: string, rows: string[]) => {
    lines.push(`${title}: ${rows.length}`);
    for (const r of rows.slice(0, 50)) lines.push(`  - ${r}`);
    if (rows.length > 50) lines.push(`  … și încă ${rows.length - 50}`);
  };
  lines.push(opts.apply ? "Curățarea la lansare — RULARE REALĂ (scris)" : "Curățarea la lansare — PROBĂ (nimic scris)");
  lines.push("Numerele și CNP-urile sunt mascate; rândul se găsește după id.");
  section("Telefoane aduse la formatul unic", plan.phoneFixes.map((f) => `${f.table} ${f.id}: «${maskPhone(f.from)}» → ${maskPhone(f.to)}`));
  section("Telefoane care nu sunt numere (lăsate neatinse)", plan.unreadablePhones.map((f) => `${f.table} ${f.id}: «${maskPhone(f.phone)}»`));
  section("Telefoane lăsate neatinse: firul există deja cu numărul corect", plan.phoneCollisions.map((f) => `${f.table} ${f.id}: «${maskPhone(f.from)}» → ${maskPhone(f.to)}`));
  section("Legături Pacient–Cabinet adăugate", plan.linksToAdd.map((l) => `pacient ${l.patientId} → cabinet ${l.practiceId}, din ${l.firstSeenAt.slice(0, 10)}`));
  section("CNP-uri marcate valide", plan.cnpToMarkValid);
  section("CNP-uri invalide (de corectat de cabinet)", plan.cnpInvalid.map((c) => `pacient ${c.id}, cabinet ${c.practiceId}: ${maskCnp(c.cnp)}`));
  section("CNP repetat în același cabinet (de verificat, ne-marcat)", plan.cnpDuplicates.map((d) => `cabinet ${d.practiceId}, CNP ${maskCnp(d.cnp)}: ${d.ids.join(", ")}`));
  section("Perechi Posibil duplicat semnalate", plan.pairsToFlag.map((x) => `cabinet ${x.practiceId}: ${x.a} / ${x.b} (${x.reason})`));
  lines.push("Nicio fișă nu a fost unită: perechile rămân de decis de un Membru.");
  return lines.join("\n");
}
