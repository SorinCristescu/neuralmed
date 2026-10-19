import { randomUUID } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// npm run docs:seed — puts the DEMO cabinet into the state the Documentație
// screenshots show: fictional patients and, around "now", one appointment in
// every status (one unconfirmed that starts in 20 minutes, so the calendar's
// confirmation alert is on).
//
// The database is shared with production. This script touches ONE practice:
// the one named in DOCS_DEMO_PRACTICE, and it refuses any practice whose name
// does not contain "Demo". It only deletes appointments of its own fictional
// patients (phones +40700 0xxxxx) in that practice, then recreates them.

const PRACTICE_NAME = process.env.DOCS_DEMO_PRACTICE ?? "Cabinet Demo NeuralMed";

const PATIENTS = [
  ["Maria", "Exemplu"],
  ["Ion", "Demonstrație"],
  ["Ana", "Model"],
  ["George", "Fictiv"],
  ["Elena", "Test"],
  ["Radu", "Exemplu"],
] as const;

const demoPhone = (i: number) => `+4070000${String(i + 1).padStart(4, "0")}`;

// Minutes from now; rounded to the 5-minute grid. Statuses as the calendar
// shows them on a normal working day.
const PLAN = [
  { at: -180, status: "completed", channel: "staff" },
  { at: -120, status: "no_show", channel: "whatsapp" },
  { at: 20, status: "booked", channel: "phone_ai" }, // confirmation alert
  { at: 75, status: "confirmed", channel: "whatsapp" },
  { at: 135, status: "booked", channel: "portal" },
  { at: 24 * 60 + 60, status: "cancelled", channel: "staff" },
] as const;

async function main() {
  if (!/demo/i.test(PRACTICE_NAME)) {
    throw new Error(`Refuz: „${PRACTICE_NAME}” nu este un cabinet demo (numele trebuie să conțină „Demo”).`);
  }
  const [practice] = await db1
    .select({ id: practices.id, name: practices.name })
    .from(practices)
    .where(eq(practices.name, PRACTICE_NAME))
    .limit(1);
  if (!practice) throw new Error(`Cabinetul demo „${PRACTICE_NAME}” nu există. Creați-l din aplicație.`);

  const physicians = await db1
    .select({ id: members.id, name: members.displayName })
    .from(members)
    .where(and(eq(members.practiceId, practice.id), eq(members.role, "physician")));
  if (physicians.length === 0) throw new Error("Cabinetul demo nu are niciun medic.");
  const physician = physicians[0];

  const [type] = await db1
    .select({ id: visitTypes.id, durationMin: visitTypes.durationMin })
    .from(visitTypes)
    .where(and(eq(visitTypes.practiceId, practice.id), eq(visitTypes.active, true)))
    .limit(1);
  if (!type) throw new Error("Cabinetul demo nu are niciun tip de vizită activ (Organizație › Program și servicii).");

  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physician.id,
    isAdmin: true,
    clinicalRole: "physician",
  };
  const patientIds = await runWithPracticeContext(ctx, async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < PATIENTS.length; i++) {
      const [firstName, familyName] = PATIENTS[i];
      const phone = demoPhone(i);
      const found = (await tx.execute(
        sql`select id from tier2.patients where phone = ${phone} and created_by_practice_id = ${practice.id} limit 1`,
      )) as unknown as { id: string }[];
      if (found.length > 0) {
        ids.push(found[0].id);
        continue;
      }
      const id = randomUUID();
      await tx.execute(sql`
        insert into tier2.patients
          (id, first_name, family_name, full_name, phone, email, created_by_practice_id)
        values (${id}, ${firstName}, ${familyName}, ${`${firstName} ${familyName}`},
                ${phone}, ${`demo.pacient${i + 1}@example.ro`}, ${practice.id})
      `);
      ids.push(id);
    }
    return ids;
  });

  const removed = await db1
    .delete(appointments)
    .where(and(eq(appointments.practiceId, practice.id), inArray(appointments.patientRef, patientIds)))
    .returning({ id: appointments.id });

  const grid = 5 * 60_000;
  const now = Math.round(Date.now() / grid) * grid;
  let created = 0;
  for (let i = 0; i < PLAN.length; i++) {
    const p = PLAN[i];
    const startsAt = new Date(now + p.at * 60_000);
    const endsAt = new Date(startsAt.getTime() + type.durationMin * 60_000);
    try {
      await db1.insert(appointments).values({
        practiceId: practice.id,
        physicianId: physician.id,
        visitTypeId: type.id,
        patientRef: patientIds[i % patientIds.length],
        startsAt,
        endsAt,
        status: p.status,
        channel: p.channel,
      });
      created++;
    } catch (err) {
      console.warn(`! ${p.status} la ${startsAt.toISOString()}: ${(err as Error).message.split("\n")[0]}`);
    }
  }
  console.log(
    `${practice.name}: ${PATIENTS.length} pacienți fictivi, ${removed.length} programări vechi șterse, ${created}/${PLAN.length} create (medic: ${physician.name}).`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
