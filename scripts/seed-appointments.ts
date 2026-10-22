// Test data only: refuses to run against production (scripts/lib/refuse-production.ts).
// Must stay the FIRST import, so it runs before any database client loads.
import "./lib/refuse-production";

import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Fills EXISTING cabinets' calendars for the next three weeks.
//
// Different job from seed-mock-data.ts, which builds a demo practice from
// nothing: this one targets cabinets that already exist (by name) and only
// adds what is missing, so it can be re-run against a database people are
// already clicking around in.
//
// Idempotent on (physician, startsAt): re-running today adds nothing, running
// next week extends the horizon. Weekends are skipped and slots stay inside
// each physician's member_availability window — an appointment outside the
// cabinet's hours is content no real calendar would show, and it makes the
// schedule views look broken rather than full.
//
// Run: node --env-file=.env.local --import tsx scripts/seed-appointments.ts
//      [--weeks 3] ["Cabinet Dr. House" "Cabinet Dr. Popescu Liviu"]

const DEFAULT_PRACTICES = ["Cabinet Dr. House", "Cabinet Dr. Popescu Liviu"];

// Inside 09:00–17:00, and off the :00/:30 grid seed-mock-data uses for its own
// week filler so the two scripts cannot collide on a slot.
const SLOTS = [
  { hour: 9, minute: 0 },
  { hour: 10, minute: 30 },
  { hour: 12, minute: 0 },
  { hour: 14, minute: 0 },
  { hour: 15, minute: 30 },
];

const PATIENTS = [
  ["Andrei", "Munteanu"],
  ["Elena", "Dobre"],
  ["Mihai", "Stoica"],
  ["Ioana", "Neagu"],
  ["Cristian", "Barbu"],
  ["Ana", "Ilie"],
  ["Vlad", "Sandu"],
  ["Gabriela", "Toma"],
  ["Radu", "Preda"],
  ["Simona", "Vasile"],
] as const;

const STATUSES = ["booked", "confirmed", "booked"] as const;
const CHANNELS = ["staff", "whatsapp", "phone_ai"] as const;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Deterministic per (practice, index) so re-runs reuse the same patients. */
function seedPhone(practiceIndex: number, i: number): string {
  return `+4076${String(practiceIndex + 1).padStart(2, "0")}${String(i + 1).padStart(5, "0")}`;
}

async function seedPractice(practiceName: string, practiceIndex: number, weeks: number) {
  const [practice] = await db1
    .select({ id: practices.id, name: practices.name, specialty: practices.specialty })
    .from(practices)
    .where(eq(practices.name, practiceName))
    .limit(1);
  if (!practice) {
    console.warn(`! practice not found, skipped: ${practiceName}`);
    return;
  }
  console.log(`\n${practice.name} (${practice.id})`);

  const physicians = await db1
    .select({ id: members.id, name: members.displayName, specialty: members.specialty })
    .from(members)
    .where(and(eq(members.practiceId, practice.id), eq(members.role, "physician")));
  if (physicians.length === 0) {
    console.warn("  ! no physicians, skipped");
    return;
  }
  console.log(`  physicians: ${physicians.map((p) => p.name).join(", ")}`);

  // --- visit types: create one only if the cabinet has none ----------------
  // The appointment's FK needs one, and a cabinet configured by hand may not
  // have got this far. The physician's own specialty wins over the practice's:
  // slots.ts matches eligible doctors on the VISIT TYPE's specialty, so a type
  // the cabinet's doctors do not carry would produce a calendar with no
  // bookable slot behind it.
  let types = await db1
    .select({ id: visitTypes.id, name: visitTypes.name, durationMin: visitTypes.durationMin })
    .from(visitTypes)
    .where(and(eq(visitTypes.practiceId, practice.id), eq(visitTypes.active, true)));
  if (types.length === 0) {
    const specialty = physicians[0].specialty ?? practice.specialty ?? "general";
    const [created] = await db1
      .insert(visitTypes)
      .values({
        practiceId: practice.id,
        name: "Consultație",
        specialty,
        durationMin: 30,
        active: true,
      })
      .returning({ id: visitTypes.id, name: visitTypes.name, durationMin: visitTypes.durationMin });
    types = [created];
    console.log(`  + visit type "Consultație" (${specialty}) — cabinet had none`);
  }

  // --- availability: Mon–Fri 09:00–17:00 for physicians who have none ------
  // weekday is MONDAY-BASED (slots.ts: extract(isodow) - 1), so 0..4 = Mon–Fri.
  for (const doc of physicians) {
    const [have] = await db1
      .select({ n: sql<number>`count(*)::int` })
      .from(memberAvailability)
      .where(eq(memberAvailability.memberId, doc.id));
    if ((have?.n ?? 0) > 0) continue;
    for (let weekday = 0; weekday <= 4; weekday++) {
      await db1.insert(memberAvailability).values({
        practiceId: practice.id,
        memberId: doc.id,
        weekday,
        startTime: "09:00",
        endTime: "17:00",
      });
    }
    console.log(`  + availability Mon–Fri 09:00–17:00 for ${doc.name} — had none`);
  }

  // --- patients (tier2, under the practice's own context) ------------------
  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physicians[0].id,
    isAdmin: true,
    clinicalRole: "physician",
  };
  const patientIds = await runWithPracticeContext(ctx, async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < PATIENTS.length; i++) {
      const [firstName, familyName] = PATIENTS[i];
      const phone = seedPhone(practiceIndex, i);
      const found = (await tx.execute(
        sql`select id from tier2.patients where phone = ${phone} limit 1`,
      )) as unknown as { id: string }[];
      if (found.length > 0) {
        ids.push(found[0].id);
        continue;
      }
      // App-generated id, no RETURNING: under FORCE RLS an INSERT ... RETURNING
      // re-checks the SELECT policy, which cannot see the row mid-insert.
      const id = randomUUID();
      await tx.execute(sql`
        insert into tier2.patients
          (id, first_name, family_name, full_name, phone, email, created_by_practice_id)
        values (${id}, ${firstName}, ${familyName}, ${`${firstName} ${familyName}`},
                ${phone}, ${`${firstName.toLowerCase()}.${familyName.toLowerCase()}@example.ro`},
                ${practice.id})
      `);
      ids.push(id);
    }
    return ids;
  });

  // --- appointments --------------------------------------------------------
  const taken = new Set(
    (
      await db1
        .select({ physicianId: appointments.physicianId, startsAt: appointments.startsAt })
        .from(appointments)
        .where(eq(appointments.practiceId, practice.id))
    ).map((a) => `${a.physicianId}|${a.startsAt.getTime()}`),
  );

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let created = 0;
  let skipped = 0;

  for (let d = 1; d <= weeks * 7; d++) {
    const day = new Date(today);
    day.setDate(day.getDate() + d);
    const dow = day.getDay(); // JS: 0=Sun
    if (dow === 0 || dow === 6) continue;

    for (let p = 0; p < physicians.length; p++) {
      // The first physician carries a full day; any second one gets the edges,
      // which is what makes the per-physician filter on the schedule views
      // visibly do something.
      const slots = p === 0 ? SLOTS : [SLOTS[1], SLOTS[3]];
      for (let s = 0; s < slots.length; s++) {
        const startsAt = new Date(day);
        startsAt.setHours(slots[s].hour, slots[s].minute, 0, 0);
        if (taken.has(`${physicians[p].id}|${startsAt.getTime()}`)) {
          skipped++;
          continue;
        }
        const type = types[(d + s + p) % types.length];
        const endsAt = new Date(startsAt.getTime() + type.durationMin * 60_000);
        try {
          await db1.insert(appointments).values({
            practiceId: practice.id,
            physicianId: physicians[p].id,
            visitTypeId: type.id,
            patientRef: patientIds[(d * 3 + s + p) % patientIds.length],
            startsAt,
            endsAt,
            status: STATUSES[(d + s) % STATUSES.length],
            channel: CHANNELS[(d + s + p) % CHANNELS.length],
          });
          taken.add(`${physicians[p].id}|${startsAt.getTime()}`);
          created++;
        } catch (err) {
          // The exclusion constraint is the authority on overlap; a clash with
          // a real appointment is a skip, not a failure of the run.
          skipped++;
          console.warn(
            `  ! ${startsAt.toISOString()} ${physicians[p].name}: ${(err as Error).message.split("\n")[0]}`,
          );
        }
      }
    }
  }
  console.log(`  appointments: ${created} created, ${skipped} already there/skipped`);
}

async function main() {
  const weeks = Number(arg("weeks") ?? 3);
  const names = process.argv.slice(2).filter((a) => !a.startsWith("--") && a !== String(weeks));
  const targets = names.length > 0 ? names : DEFAULT_PRACTICES;
  console.log(`Seeding ${weeks} week(s) for: ${targets.join(", ")}`);
  for (let i = 0; i < targets.length; i++) await seedPractice(targets[i], i, weeks);
  console.log("\nDone.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
