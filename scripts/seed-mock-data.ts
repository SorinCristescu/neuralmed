// Test data only: refuses to run against production (scripts/lib/refuse-production.ts).
// Must stay the FIRST import, so it runs before any database client loads.
import "./lib/refuse-production";

import { randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { STARTERS } from "@/features/forms/starters";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext, type Tier2Tx } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Idempotent mock-data seeder for "Cabinet Dr. House" (Task 8, role-model
// redesign). Fills the founder's real practice with Romanian-realistic
// clinical data so every screen has content when they sign in.
//
// TAGGING / IDEMPOTENCY SCHEME (re-runs upsert, never duplicate):
//   - members:        natural key (practiceId, clerkUserId) — deterministic
//                      mock clerk ids, guarded by a pre-check SELECT.
//   - patients:        reserved phone range +40766000001..+40766000040 — a
//                      SELECT-by-phone guard (no unique constraint on phone).
//   - visit types:     natural key (practiceId, name) — pre-check SELECT.
//   - form templates:  natural key (practiceId, name) — pre-check SELECT;
//                      versions carry a real (templateId, version) unique
//                      constraint, so onConflictDoNothing is used too
//                      (published versions are DB-immutable — never update).
//   - appointments:    natural key (physicianId, startsAt) — pre-check
//                      SELECT (the exclusion constraint only blocks
//                      *overlapping* live rows, not exact repeats once one
//                      is cancelled, so an explicit guard is required).
//   - visits:          natural key (appointmentId) — pre-check SELECT.
//   - notes:           real unique constraint on visitId — onConflictDoNothing.
//   - prescriptions:   natural key (noteId) — pre-check SELECT (no constraint).
//   - conversations:   real unique constraint (practiceId, patientPhone,
//                      channel) — onConflictDoNothing.
//   - tasks:           natural key stamped into detail.mockKey — pre-check
//                      via a jsonb ->> lookup (no constraint).
//
// Run: npm run seed:mock (loads .env.local — writes to the LIVE Supabase DB).

const PRACTICE_NAME = "Cabinet Dr. House";
const FOUNDER_CLERK_ID = "user_3G6JjrZIGdrF0md9Gmc1vaQzdSJ";
const PHYSICIAN2_CLERK_ID = "user_mock_dh_physician2";
const ASSISTANT_CLERK_ID = "user_mock_dh_assistant1";
const PHONE_PREFIX = "+40766"; // reserved mock-patient range
const PATIENT_COUNT = 40;

// ── Romanian name pools (deterministic combination by index) ────────────────
const FIRST_NAMES_F = [
  "Maria", "Elena", "Ioana", "Ana", "Gabriela", "Daniela", "Mihaela",
  "Raluca", "Simona", "Carmen", "Andreea", "Cristina", "Alina", "Diana",
  "Roxana",
];
const FIRST_NAMES_M = [
  "Andrei", "Ion", "Mihai", "Alexandru", "Cristian", "Florin", "Adrian",
  "Bogdan", "Ștefan", "Vasile", "Gabriel", "Marius", "Cosmin", "Radu",
  "Daniel",
];
const LAST_NAMES = [
  "Popescu", "Ionescu", "Popa", "Stan", "Dumitru", "Gheorghe", "Constantin",
  "Marin", "Tudor", "Stoica", "Matei", "Ciobanu", "Rusu", "Munteanu",
  "Vasilescu", "Dinu", "Barbu", "Nistor", "Radu", "Enache",
];

function patientName(i: number): {
  firstName: string;
  familyName: string;
  female: boolean;
} {
  const female = i % 2 === 0;
  const pool = female ? FIRST_NAMES_F : FIRST_NAMES_M;
  return {
    firstName: pool[i % pool.length],
    familyName: LAST_NAMES[(i * 7) % LAST_NAMES.length],
    female,
  };
}

// Deterministic mock email on the RFC 2606 reserved domain (never routable,
// so a stray notification cannot reach a real inbox). NFD + the ASCII-only
// filter folds diacritics: "Ștefan Nistor" → stefan.nistor7@example.com. The
// index suffix keeps it unique where the name pools repeat a combination.
function mockEmail(i: number, firstName: string, familyName: string): string {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[^a-zA-Z]/g, "")
      .toLowerCase();
  return `${fold(firstName)}.${fold(familyName)}${i}@example.com`;
}

// Checksum-VALID 13-digit CNP: the patient form now rejects a bad control
// digit (isValidCnp), so seeded rows must survive a round-trip through it —
// a mock record you cannot re-save is a trap during manual testing.
const CNP_WEIGHTS = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];
function mockCnp(i: number, female: boolean): string {
  const year = 1950 + (i % 60);
  const century = year < 2000 ? (female ? "2" : "1") : female ? "6" : "5";
  const yy = String(year % 100).padStart(2, "0");
  const mm = String((i % 12) + 1).padStart(2, "0");
  const dd = String((i % 28) + 1).padStart(2, "0");
  const county = String((i % 46) + 1).padStart(2, "0");
  const seq = String((i % 999) + 1).padStart(3, "0");
  const first12 = `${century}${yy}${mm}${dd}${county}${seq}`;
  const sum = CNP_WEIGHTS.reduce((acc, w, k) => acc + w * Number(first12[k]), 0);
  const control = sum % 11 === 10 ? 1 : sum % 11;
  return `${first12}${control}`;
}

function mockPhone(i: number): string {
  return `${PHONE_PREFIX}${String(i).padStart(6, "0")}`;
}

function mockDob(i: number): string {
  const year = 1950 + (i % 60);
  const month = String((i % 12) + 1).padStart(2, "0");
  const day = String((i % 28) + 1).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// ── Summary tracking ─────────────────────────────────────────────────────────
const summary: Record<string, { created: number; existing: number }> = {};
function tally(entity: string, created: boolean) {
  summary[entity] ??= { created: 0, existing: 0 };
  if (created) summary[entity].created++;
  else summary[entity].existing++;
}

async function rows<T>(tx: Tier2Tx, q: ReturnType<typeof sql>): Promise<T[]> {
  return (await tx.execute(q)) as unknown as T[];
}

// A plain JS array mis-binds through postgres.js as a comma-tuple, not an
// array literal (`= any($1)` needs a real array) — see uuidArray/textArray
// in features/schedule/server/appointments.ts and scribe/server/confirm.ts.
function textArrayLiteral(values: string[]) {
  return sql`ARRAY[${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )}]::varchar[]`;
}

// The clinical-note template schema, hoisted out of Step 3 because Step 7b
// needs it too: note fields live in ROWS since migration 0062/0063, and
// writeNoteFields walks the pinned schema to know each field's type.
const CLINICAL_NOTE_SCHEMA = {
  title: "Notă consultație cardiologie",
  locale: "ro",
  fields: [
    { key: "motiv_prezentare", label: "Motivul prezentării", type: "textarea", required: true },
    { key: "tensiune_arteriala", label: "Tensiune arterială", type: "number", required: true, unit: "mmHg" },
    { key: "diagnostic", label: "Diagnostic", type: "text", required: true, safetyType: "icd10" },
    { key: "tratament", label: "Tratament", type: "textarea", required: false, safetyType: "medication" },
    { key: "observatii", label: "Observații", type: "textarea", required: false },
  ],
} as const;

async function main() {
  // ── Step 0: resolve the target practice + founder (fail loudly) ───────────
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.name, PRACTICE_NAME),
  });
  if (!practice) {
    console.error(`BLOCKED: no practice named "${PRACTICE_NAME}" exists.`);
    process.exit(1);
  }
  const practiceId = practice.id;

  const founder = await db1.query.members.findFirst({
    where: and(
      eq(members.practiceId, practiceId),
      eq(members.clerkUserId, FOUNDER_CLERK_ID),
    ),
  });
  if (!founder) {
    console.error(
      `BLOCKED: founder member (clerk_user_id=${FOUNDER_CLERK_ID}) not found in "${PRACTICE_NAME}".`,
    );
    process.exit(1);
  }
  const founderMemberId = founder.id;

  // ── Step 1: founder = pure admin + declared physician/cardiologie ────────
  const founderChanged =
    !founder.isAdmin || founder.role !== "physician" || founder.specialty !== "cardiologie";
  await db1
    .update(members)
    .set({ isAdmin: true, role: "physician", specialty: "cardiologie" })
    .where(eq(members.id, founderMemberId));
  tally("founder role", founderChanged);

  const founderCtx: PracticeContext = {
    practiceId,
    memberId: founderMemberId,
    isAdmin: true,
    clinicalRole: "physician",
    clerkUserId: FOUNDER_CLERK_ID,
  };

  // ── Step 2: second physician + one assistant ──────────────────────────────
  async function upsertMockMember(input: {
    clerkUserId: string;
    role: "physician" | "assistant";
    displayName: string;
  }): Promise<string> {
    const existing = await db1.query.members.findFirst({
      where: and(
        eq(members.practiceId, practiceId),
        eq(members.clerkUserId, input.clerkUserId),
      ),
    });
    if (existing) {
      tally("members", false);
      return existing.id;
    }
    const [row] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: input.clerkUserId,
        role: input.role,
        isAdmin: false,
        displayName: input.displayName,
        specialty: input.role === "physician" ? "cardiologie" : undefined,
      })
      .onConflictDoNothing()
      .returning({ id: members.id });
    tally("members", true);
    return row.id;
  }

  const physician2Id = await upsertMockMember({
    clerkUserId: PHYSICIAN2_CLERK_ID,
    role: "physician",
    displayName: "Dr. Elena Rădulescu",
  });
  // Seeded for realism (calendar/tasks); its id isn't referenced further.
  await upsertMockMember({
    clerkUserId: ASSISTANT_CLERK_ID,
    role: "assistant",
    displayName: "Ioana Marinescu",
  });

  // ── Step 3: form templates + published versions ──────────────────────────
  async function upsertFormTemplate(input: {
    kind: "clinical_note" | "previsit_intake" | "consent";
    name: string;
    schema: unknown;
    /** Records which starter this template was forked from. The assignment
     *  engine resolves consents BY STARTER KEY, and the link surface derives
     *  the consent kind from it — a consent template without one is invisible
     *  to both. */
    starterKey?: string;
  }): Promise<{ templateId: string; versionId: string }> {
    let template = await db1.query.formTemplates.findFirst({
      where: and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.name, input.name),
      ),
    });
    if (!template) {
      const [row] = await db1
        .insert(formTemplates)
        .values({
          practiceId,
          kind: input.kind,
          name: input.name,
          status: "active",
          currentVersion: 1,
          source: input.starterKey ? "starter_template" : "builder",
          sourceStarterKey: input.starterKey,
        })
        .returning();
      template = row;
      tally("form templates", true);
    } else {
      tally("form templates", false);
    }

    let version = await db1.query.formTemplateVersions.findFirst({
      where: and(
        eq(formTemplateVersions.templateId, template.id),
        eq(formTemplateVersions.version, 1),
      ),
    });
    if (!version) {
      const [row] = await db1
        .insert(formTemplateVersions)
        .values({
          templateId: template.id,
          version: 1,
          schema: input.schema,
          publishedBy: founderMemberId,
          publishedAt: new Date(),
        })
        .onConflictDoNothing()
        .returning();
      version = row;
      tally("form template versions", true);
    } else {
      tally("form template versions", false);
    }
    return { templateId: template.id, versionId: version!.id };
  }

  const clinicalNoteForm = await upsertFormTemplate({
    kind: "clinical_note",
    name: "Notă consultație cardiologie",
    schema: CLINICAL_NOTE_SCHEMA,
  });

  await upsertFormTemplate({
    kind: "previsit_intake",
    name: "Fișă preconsultație",
    schema: {
      title: "Fișă preconsultație",
      locale: "ro",
      fields: [
        { key: "motiv_vizita", label: "Motivul vizitei", type: "text", required: true },
        {
          key: "simptome",
          label: "Simptome",
          type: "multiselect",
          required: false,
          options: [
            { value: "durere_toracica", label: "Durere toracică" },
            { value: "palpitatii", label: "Palpitații" },
            { value: "dispnee", label: "Dispnee" },
            { value: "ameteli", label: "Amețeli" },
          ],
        },
        { key: "istoric_medical", label: "Istoric medical", type: "textarea", required: false },
      ],
    },
  });

  // The consent + intake forms the ASSIGNMENT ENGINE resolves (0069). Without
  // published versions of these, every booking mints an invitation with zero
  // forms behind it — the practice sees "nothing outstanding" for a patient who
  // has signed nothing. Seeded from the vetted starters so the legal core is
  // the reviewed wording, not something written here.
  for (const key of [
    "consent_gdpr_contact",
    "consent_gdpr_health_data",
    "consent_audio_recording",
    "intake_generic",
  ] as const) {
    const starter = STARTERS[key];
    if (!starter) continue;
    await upsertFormTemplate({
      kind: starter.kind as "previsit_intake" | "consent",
      name: starter.name,
      schema: starter.schema,
      starterKey: key,
    });
  }

  // ── Step 4: visit types ────────────────────────────────────────────────────
  const visitTypeDefs = [
    { name: "Consultație cardiologie", durationMin: 30, priceCents: 25000 },
    { name: "Control cardiologie", durationMin: 20, priceCents: 15000 },
    { name: "Consultație de urgență", durationMin: 45, priceCents: 35000 },
  ];
  const visitTypeIds: string[] = [];
  for (const def of visitTypeDefs) {
    let vt = await db1.query.visitTypes.findFirst({
      where: and(eq(visitTypes.practiceId, practiceId), eq(visitTypes.name, def.name)),
    });
    if (!vt) {
      const [row] = await db1
        .insert(visitTypes)
        .values({
          practiceId,
          name: def.name,
          specialty: "cardiologie",
          durationMin: def.durationMin,
          priceCents: def.priceCents,
          noteTemplateId: clinicalNoteForm.templateId,
        })
        .returning();
      vt = row;
      tally("visit types", true);
    } else {
      tally("visit types", false);
    }
    visitTypeIds.push(vt.id);
  }

  // ── Step 5: patients ───────────────────────────────────────────────────────
  const patientPhones = Array.from({ length: PATIENT_COUNT }, (_, i) => mockPhone(i + 1));
  const patientIds: string[] = await runWithPracticeContext(founderCtx, async (tx) => {
    const existing = await rows<{ phone: string; id: string }>(
      tx,
      sql`select phone, id from tier2.patients where phone = any(${textArrayLiteral(patientPhones)})`,
    );
    const byPhone = new Map(existing.map((r) => [r.phone, r.id]));
    const ids: string[] = [];
    for (let i = 0; i < PATIENT_COUNT; i++) {
      const phone = patientPhones[i];
      const { firstName, familyName, female } = patientName(i);
      const email = mockEmail(i, firstName, familyName);
      const cnp = mockCnp(i, female);
      const dob = mockDob(i);
      const already = byPhone.get(phone);
      if (already) {
        // Re-runs top up the columns 0053 added (name parts, email) and the
        // now checksum-valid CNP — the phone guard alone would leave rows
        // seeded before this migration permanently half-filled. full_name is
        // left to the trigger.
        await tx.execute(sql`
          update tier2.patients
          set first_name = ${firstName}, family_name = ${familyName},
              email = coalesce(email, ${email}), cnp = ${cnp},
              date_of_birth = coalesce(date_of_birth, ${dob}::date)
          where id = ${already}
        `);
        tally("patients", false);
        ids.push(already);
        continue;
      }
      const id = randomUUID();
      // App-generated id, NO RETURNING (see resolvePatient in
      // features/schedule/server/appointments.ts): under FORCE RLS,
      // INSERT ... RETURNING re-checks the SELECT policy (patient_visible),
      // which cannot see the row inside its own insert statement.
      await tx.execute(sql`
        insert into tier2.patients
          (id, first_name, family_name, full_name, phone, email, cnp,
           date_of_birth, created_by_practice_id)
        values (${id}, ${firstName}, ${familyName}, ${`${firstName} ${familyName}`},
                ${phone}, ${email}, ${cnp}, ${dob}, ${practiceId})
      `);
      tally("patients", true);
      ids.push(id);
    }
    return ids;
  });

  // ── Step 6: appointments (previous + next 2 weeks, tier1, plain db1 insert) ─
  // Guarded per (physicianId, patientRef) — NOT (physicianId, startsAt) — because
  // startsAt is computed relative to todayMidnight (now()) and would move on a
  // cross-day re-run, missing the guard and inserting duplicate appointments
  // (plus re-derived visits/notes/prescriptions). The (d, p) -> patientIndex
  // mapping below is a pure function of (d, p) only — it doesn't depend on
  // "today" — so for a fixed physician each mock patient index appears at most
  // once across d ∈ [-14, 14] (29 < PATIENT_COUNT), making (physicianId,
  // patientRef) a stable natural key across calendar days.
  const CHANNELS = ["whatsapp", "phone_ai", "staff", "portal"] as const;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const physicianIds = [founderMemberId, physician2Id];

  const existingAppts = await db1
    .select({
      id: appointments.id,
      physicianId: appointments.physicianId,
      startsAt: appointments.startsAt,
      status: appointments.status,
      patientRef: appointments.patientRef,
    })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, practiceId),
        inArray(appointments.physicianId, physicianIds),
      ),
    );
  const apptByKey = new Map(
    existingAppts.map((a) => [`${a.physicianId}|${a.patientRef}`, a]),
  );

  type SeededAppt = {
    id: string;
    physicianId: string;
    startsAt: Date;
    status: string;
    patientRef: string;
  };
  const allAppts: SeededAppt[] = [];

  for (let d = -14; d <= 14; d++) {
    for (let p = 0; p < physicianIds.length; p++) {
      if ((d + p) % 3 === 0) continue; // deterministic gaps
      const physicianId = physicianIds[p];
      const patientIndex = (((d + p * 13) % PATIENT_COUNT) + PATIENT_COUNT) % PATIENT_COUNT;
      const patientRef = patientIds[patientIndex];
      const key = `${physicianId}|${patientRef}`;

      const existing = apptByKey.get(key);
      if (existing) {
        tally("appointments", false);
        allAppts.push({
          id: existing.id,
          physicianId: existing.physicianId,
          startsAt: new Date(existing.startsAt),
          status: existing.status,
          patientRef: existing.patientRef,
        });
        continue;
      }

      const hour = 9 + ((Math.abs(d) + p) % 7);
      const minute = (d % 2 === 0 ? 0 : 30) as 0 | 30;
      const startsAt = new Date(todayMidnight);
      startsAt.setDate(startsAt.getDate() + d);
      startsAt.setHours(hour, minute, 0, 0);

      const vtIndex = (((d + p + 10) % visitTypeDefs.length) + visitTypeDefs.length) % visitTypeDefs.length;
      const visitTypeId = visitTypeIds[vtIndex];
      const durationMin = visitTypeDefs[vtIndex].durationMin;
      const endsAt = new Date(startsAt.getTime() + durationMin * 60_000);
      const channel = CHANNELS[(((d + p) % CHANNELS.length) + CHANNELS.length) % CHANNELS.length];
      const isPast = startsAt.getTime() < now.getTime();
      const status = isPast
        ? (["completed", "completed", "completed", "cancelled", "no_show"] as const)[
            (((d + p) % 5) + 5) % 5
          ]
        : (["booked", "booked", "confirmed"] as const)[(((d + p) % 3) + 3) % 3];

      try {
        const [row] = await db1
          .insert(appointments)
          .values({
            practiceId,
            physicianId,
            visitTypeId,
            patientRef,
            startsAt,
            endsAt,
            status,
            channel,
          })
          .returning({ id: appointments.id });
        tally("appointments", true);
        allAppts.push({ id: row.id, physicianId, startsAt, status, patientRef });
      } catch (err) {
        // Defensive only: a real (non-mock) appointment already occupying
        // this exact slot for this physician. Skip rather than crash a
        // seed run against the live DB.
        console.warn(`  ! skipped appointment slot ${key}: ${(err as Error).message}`);
      }
    }
  }

  // ── Step 6b: four extra appointments TODAY for the founder ────────────────
  // The generated grid gives each physician at most one slot per day, which
  // leaves the Azi page too thin to work with. These fill the founder's day
  // at fixed times, guarded on (physicianId, startsAt) so re-runs add none.
  const TODAY_SLOTS = [
    { hour: 8, minute: 30, status: "confirmed" as const },
    { hour: 11, minute: 0, status: "booked" as const },
    { hour: 13, minute: 30, status: "confirmed" as const },
    { hour: 16, minute: 30, status: "booked" as const },
  ];
  const takenToday = new Set(
    existingAppts
      .filter(
        (a) =>
          a.physicianId === founderMemberId &&
          new Date(a.startsAt).toDateString() === todayMidnight.toDateString(),
      )
      .map((a) => new Date(a.startsAt).getTime()),
  );

  for (let i = 0; i < TODAY_SLOTS.length; i++) {
    const slot = TODAY_SLOTS[i];
    const startsAt = new Date(todayMidnight);
    startsAt.setHours(slot.hour, slot.minute, 0, 0);
    if (takenToday.has(startsAt.getTime())) {
      tally("today appointments", false);
      continue;
    }
    // Patients from the far end of the pool, so these do not collide with the
    // (d, p) -> patientIndex mapping the generated grid uses.
    const patientRef = patientIds[(PATIENT_COUNT - 1 - i + PATIENT_COUNT) % PATIENT_COUNT];
    const vtIndex = i % visitTypeDefs.length;
    const endsAt = new Date(
      startsAt.getTime() + visitTypeDefs[vtIndex].durationMin * 60_000,
    );
    try {
      const [row] = await db1
        .insert(appointments)
        .values({
          practiceId,
          physicianId: founderMemberId,
          visitTypeId: visitTypeIds[vtIndex],
          patientRef,
          startsAt,
          endsAt,
          status: slot.status,
          channel: CHANNELS[i % CHANNELS.length],
        })
        .returning({ id: appointments.id });
      tally("today appointments", true);
      allAppts.push({
        id: row.id,
        physicianId: founderMemberId,
        startsAt,
        status: slot.status,
        patientRef,
      });
    } catch (err) {
      console.warn(
        `  ! skipped today slot ${slot.hour}:${slot.minute}: ${(err as Error).message}`,
      );
    }
  }

  // ── Step 6c: the coming week, filled ──────────────────────────────────────
  // The (d, p) grid above is guarded on (physicianId, patientRef), which is
  // stable across calendar days BY DESIGN — so a seed run weeks after the
  // first one finds every key already taken and refreshes NOTHING. The
  // calendar therefore ages out. This step exists to keep the next week
  // populated on every run: fixed slots per weekday, guarded on
  // (physicianId, startsAt), so re-running today adds none and running next
  // week adds that week. Weekends are skipped — member_availability is
  // Mon–Fri, so a Sunday appointment is content no real cabinet would show.
  //
  // Slot times avoid the grid's 9:00–15:45 band collisions for these days;
  // if a real appointment already holds a slot the insert is caught below.
  const WEEK_SLOTS = [
    { hour: 8, minute: 0 },
    { hour: 12, minute: 0 },
    { hour: 16, minute: 30 },
  ];
  const takenByPhysicianTime = new Set(
    existingAppts.map((a) => `${a.physicianId}|${new Date(a.startsAt).getTime()}`),
  );
  // Patient windows the (d, p) grid never uses for that physician (p=0 covers
  // 0–14 and 26–39; p=1 covers 39 and 0–27), so a week appointment can never
  // shadow a grid key and steal its derived visit.
  const WEEK_PATIENTS: Record<number, [number, number]> = { 0: [15, 25], 1: [28, 38] };

  for (let d = 1; d <= 7; d++) {
    const day = new Date(todayMidnight);
    day.setDate(day.getDate() + d);
    if (day.getDay() === 0 || day.getDay() === 6) continue; // Sun/Sat

    for (let p = 0; p < physicianIds.length; p++) {
      const physicianId = physicianIds[p];
      const [lo, hi] = WEEK_PATIENTS[p];
      // The founder gets the full day (their calendar is the one under test);
      // the second physician gets the two edge slots, enough to prove the
      // per-physician filter on the schedule views.
      const slots = p === 0 ? WEEK_SLOTS : [WEEK_SLOTS[0], WEEK_SLOTS[2]];

      for (let s = 0; s < slots.length; s++) {
        const startsAt = new Date(day);
        startsAt.setHours(slots[s].hour, slots[s].minute, 0, 0);
        if (takenByPhysicianTime.has(`${physicianId}|${startsAt.getTime()}`)) {
          tally("week appointments", false);
          continue;
        }
        const patientRef = patientIds[lo + ((d * 3 + s) % (hi - lo + 1))];
        const vtIndex = (d + s + p) % visitTypeDefs.length;
        const endsAt = new Date(
          startsAt.getTime() + visitTypeDefs[vtIndex].durationMin * 60_000,
        );
        const status = (["booked", "confirmed", "booked"] as const)[(d + s) % 3];
        try {
          const [row] = await db1
            .insert(appointments)
            .values({
              practiceId,
              physicianId,
              visitTypeId: visitTypeIds[vtIndex],
              patientRef,
              startsAt,
              endsAt,
              status,
              channel: CHANNELS[(d + s + p) % CHANNELS.length],
            })
            .returning({ id: appointments.id });
          tally("week appointments", true);
          allAppts.push({ id: row.id, physicianId, startsAt, status, patientRef });
        } catch (err) {
          console.warn(
            `  ! skipped week slot d+${d} ${slots[s].hour}:${slots[s].minute}: ${(err as Error).message}`,
          );
        }
      }
    }
  }

  // ── Step 7: visits + confirmed notes + a prescription, for a subset of the
  // founder's own completed past appointments (RLS-visible to the founder). ─
  const founderCompletedPast = allAppts
    .filter((a) => a.physicianId === founderMemberId && a.status === "completed")
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, 10);

  const DIAGNOSES = [
    { code: "I10", name: "Hipertensiune arterială esențială" },
    { code: "I25.9", name: "Cardiopatie ischemică cronică, nespecificată" },
    { code: "I48.9", name: "Fibrilație atrială, nespecificată" },
    { code: "E11.9", name: "Diabet zaharat tip 2, fără complicații" },
  ];
  const DRUGS = [
    { drug: "Enalapril", dose: "10mg", frequency: "1x/zi", duration: "30 zile" },
    { drug: "Bisoprolol", dose: "5mg", frequency: "1x/zi", duration: "30 zile" },
    { drug: "Atorvastatină", dose: "20mg", frequency: "1x/zi seara", duration: "90 zile" },
  ];

  await runWithPracticeContext(founderCtx, async (tx) => {
    for (let i = 0; i < founderCompletedPast.length; i++) {
      const appt = founderCompletedPast[i];

      const existingVisit = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.visits where appointment_id = ${appt.id}`,
      );
      let visitId: string;
      if (existingVisit.length > 0) {
        tally("visits", false);
        visitId = existingVisit[0].id;
      } else {
        visitId = randomUUID();
        await tx.execute(sql`
          insert into tier2.visits
            (id, practice_id, physician_id, patient_id, appointment_id,
             note_template_version_id, status, started_at, ended_at)
          values (${visitId}, ${practiceId}, ${founderMemberId}, ${appt.patientRef}, ${appt.id},
                  ${clinicalNoteForm.versionId}, 'confirmed', ${appt.startsAt.toISOString()},
                  ${appt.startsAt.toISOString()})
        `);
        tally("visits", true);
      }

      const existingNote = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.notes where visit_id = ${visitId}`,
      );
      let noteId: string;
      const diagnosis = DIAGNOSES[i % DIAGNOSES.length];
      if (existingNote.length > 0) {
        tally("notes", false);
        noteId = existingNote[0].id;
      } else {
        noteId = randomUUID();
        const fields = {
          motiv_prezentare: "Control periodic, fără simptome noi acuzate.",
          tensiune_arteriala: 130 + (i % 20),
          diagnostic: [diagnosis],
          tratament: [{ ...DRUGS[i % DRUGS.length], confirmedAt: new Date().toISOString() }],
        };
        await tx.execute(sql`
          insert into tier2.notes
            (id, visit_id, practice_id, physician_id, patient_id, template_version_id,
             fields, icd10_codes, confirmed_by)
          values (${noteId}, ${visitId}, ${practiceId}, ${founderMemberId}, ${appt.patientRef},
                  ${clinicalNoteForm.versionId}, ${JSON.stringify(fields)}::jsonb,
                  ${`{${diagnosis.code}}`}::text[], ${founderMemberId})
          on conflict (visit_id) do nothing
        `);
        tally("notes", true);
      }

      const existingRx = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.prescriptions where note_id = ${noteId}`,
      );
      if (existingRx.length > 0) {
        tally("prescriptions", false);
      } else {
        // W5: the lines are rows (tier2.prescription_line), and each one is
        // NOT NULL on its confirming physician — a seeded prescription cannot
        // be less confirmed than a real one.
        const drug = DRUGS[i % DRUGS.length];
        const [rx] = await rows<{ id: string }>(
          tx,
          sql`
            insert into tier2.prescriptions
              (note_id, practice_id, physician_id, patient_id, issued_at,
               confirmed_by, confirmed_at)
            values (${noteId}, ${practiceId}, ${founderMemberId},
                    ${appt.patientRef}, now(), ${founderMemberId}, now())
            returning id
          `,
        );
        await tx.execute(sql`
          insert into tier2.prescription_line
            (prescription_id, practice_id, physician_id, patient_id, line_no,
             commercial_name, dose, frequency, duration_text,
             confirmed_by, confirmed_at)
          values (${rx.id}, ${practiceId}, ${founderMemberId},
                  ${appt.patientRef}, 1, ${drug.drug}, ${drug.dose ?? null},
                  ${drug.frequency ?? null}, ${drug.duration ?? null},
                  ${founderMemberId}, now())
        `);
        tally("prescriptions", true);
      }
    }
  });

  // ── Step 7b: two draft_ready visits per physician ─────────────────────────
  // The "schițe în așteptare" the review queue is built around (TASK-043).
  // Each needs the full pipeline output the review surface reads: a visit in
  // draft_ready with draft_ready_at stamped (the queue's ordering key), a
  // transcript carrying the REDACTED text, and a note_drafts row whose fields
  // use the extraction shape {value, confidence, evidence, status}.
  //
  // Idempotent on the visit's appointment_id, exactly like Step 7.
  const DRAFT_SEEDS = [
    {
      motiv: "Pacientul acuză palpitații intermitente de aproximativ două săptămâni.",
      transcript:
        "Bună ziua. De vreo două săptămâni am palpitații care vin și trec, mai ales seara. Nu am dureri în piept. Tensiunea măsurată acasă a fost 138 cu 85.",
      tensiune: "138",
      diagnostic: ["fibrilație atrială"],
      tratament: [{ drug: "Bisoprolol", dose: "5mg", frequency: "1x/zi", duration: "30 zile" }],
    },
    {
      motiv: "Control periodic; pacientul raportează oboseală la efort moderat.",
      transcript:
        "Am venit la control. Mă obosesc mai repede când urc scările. În rest mă simt bine, îmi iau tratamentul zilnic.",
      tensiune: "145",
      diagnostic: ["hipertensiune arterială"],
      tratament: [{ drug: "Enalapril", dose: "10mg", frequency: "1x/zi", duration: "30 zile" }],
    },
  ];
  const extracted = (value: unknown, evidence: string | null) => ({
    value,
    confidence: 0.88,
    evidence,
    status: "pending",
  });

  for (const physicianId of physicianIds) {
    const physicianCtx: PracticeContext = {
      ...founderCtx,
      memberId: physicianId,
      isAdmin: physicianId === founderMemberId,
      clerkUserId:
        physicianId === founderMemberId ? FOUNDER_CLERK_ID : PHYSICIAN2_CLERK_ID,
    };
    // Their own past appointments that have no visit yet — Step 7 already
    // consumed some of the founder's for confirmed notes.
    const candidates = allAppts
      .filter((a) => a.physicianId === physicianId && a.startsAt < now)
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());

    await runWithPracticeContext(physicianCtx, async (tx) => {
      let made = 0;
      for (const appt of candidates) {
        if (made >= DRAFT_SEEDS.length) break;
        const taken = await rows<{ id: string }>(
          tx,
          sql`select id from tier2.visits where appointment_id = ${appt.id}`,
        );
        if (taken.length > 0) continue;

        const seed = DRAFT_SEEDS[made];
        const readyAt = new Date(appt.startsAt.getTime() + 45 * 60_000);
        const visitId = randomUUID();
        await tx.execute(sql`
          insert into tier2.visits
            (id, practice_id, physician_id, patient_id, appointment_id,
             note_template_version_id, status, started_at, ended_at, draft_ready_at)
          values (${visitId}, ${practiceId}, ${physicianId}, ${appt.patientRef}, ${appt.id},
                  ${clinicalNoteForm.versionId}, 'draft_ready',
                  ${appt.startsAt.toISOString()}, ${appt.startsAt.toISOString()},
                  ${readyAt.toISOString()})
        `);

        const transcriptId = randomUUID();
        await tx.execute(sql`
          insert into tier2.transcripts
            (id, visit_id, practice_id, physician_id, raw_text, redacted_text, redaction_map)
          values (${transcriptId}, ${visitId}, ${practiceId}, ${physicianId},
                  ${seed.transcript}, ${seed.transcript}, '[]'::jsonb)
        `);

        const fields = {
          motiv_prezentare: extracted(seed.motiv, seed.transcript.slice(0, 60)),
          tensiune_arteriala: extracted(seed.tensiune, seed.transcript.slice(-40)),
          diagnostic: extracted(seed.diagnostic, seed.transcript.slice(0, 50)),
          tratament: extracted(seed.tratament, null),
          observatii: extracted(null, null),
        };
        await tx.execute(sql`
          insert into tier2.note_drafts
            (visit_id, practice_id, physician_id, transcript_id)
          values (${visitId}, ${practiceId}, ${physicianId}, ${transcriptId})
          on conflict (visit_id) do nothing
        `);
        // Migration 0063 dropped note_drafts.fields: a draft's values are rows
        // in tier2.visit_note_field now. The production writer
        // (scribe/server/note-fields.ts) carries the `server-only` marker, which
        // throws in a plain node script — so the INSERT is spelled out here for
        // the five fields of CLINICAL_NOTE_SCHEMA, with the same column choice
        // its codec makes: number → value_num, composite → value_json, the
        // rest → value_text.
        const FIELD_ROWS: {
          key: keyof typeof fields;
          type: string;
          safety: string | null;
          col: "text" | "num" | "json";
        }[] = [
          { key: "motiv_prezentare", type: "textarea", safety: null, col: "text" },
          { key: "tensiune_arteriala", type: "number", safety: null, col: "num" },
          { key: "diagnostic", type: "text", safety: "icd10", col: "json" },
          { key: "tratament", type: "textarea", safety: "medication", col: "json" },
          { key: "observatii", type: "textarea", safety: null, col: "text" },
        ];
        for (const f of FIELD_ROWS) {
          const entry = fields[f.key];
          const v = entry.value;
          await tx.execute(sql`
            insert into tier2.visit_note_field
              (visit_id, practice_id, physician_id, field_key, field_type,
               safety_type, value_text, value_num, value_json,
               status, ai_suggested, confidence, evidence)
            values (${visitId}, ${practiceId}, ${physicianId}, ${f.key}, ${f.type},
                    ${f.safety},
                    ${f.col === "text" && v !== null ? String(v) : null},
                    ${f.col === "num" && v !== null ? Number(v) : null},
                    ${f.col === "json" && v !== null ? JSON.stringify(v) : null}::jsonb,
                    ${entry.status}, true, ${entry.confidence}, ${entry.evidence})
            on conflict (visit_id, field_key) do nothing
          `);
        }
        tally("draft visits", true);
        made++;
      }
      for (let i = made; i < DRAFT_SEEDS.length; i++) tally("draft visits", false);
    });
  }

  // ── Step 8: WhatsApp conversations (practice-scoped) ──────────────────────
  const CONVO_MESSAGES = [
    "Bună ziua, aș dori o programare săptămâna aceasta.",
    "Bună ziua, pot să văd rezultatele analizelor?",
    "Bună, aș vrea să reprogramez consultația.",
    "Bună ziua, am o durere în piept de câteva zile.",
    "Bună ziua, mai aveți locuri libere mâine?",
    "Bună, am nevoie de o rețetă nouă pentru tratament.",
    "Bună ziua, la ce oră este programarea mea?",
    "Bună, vă mulțumesc pentru consultație!",
  ];
  await runWithPracticeContext(founderCtx, async (tx) => {
    for (let i = 0; i < CONVO_MESSAGES.length; i++) {
      const phone = patientPhones[i];
      const messages = [
        { role: "patient", body: CONVO_MESSAGES[i], ts: new Date(now.getTime() - i * 3_600_000).toISOString() },
        { role: "agent", body: "Bună ziua! Un moment, verific calendarul.", ts: new Date(now.getTime() - i * 3_600_000 + 60_000).toISOString() },
      ];
      const id = randomUUID();
      const result = await tx.execute(sql`
        insert into tier2.conversations (id, practice_id, patient_phone, channel, messages, last_message_at)
        values (${id}, ${practiceId}, ${phone}, 'whatsapp', ${JSON.stringify(messages)}::jsonb, ${messages[1].ts})
        on conflict (practice_id, patient_phone, channel) do nothing
        returning id
      `);
      tally("conversations", (result as unknown as unknown[]).length > 0);
    }
  });

  // ── Step 9: tasks (open + done, mixed physician/assistant assignment) ────
  const TASK_DEFS: { role: "physician" | "assistant"; source: string; status: "open" | "done"; note: string }[] = [
    { role: "assistant", source: "reception_handoff", status: "open", note: "Pacient dorește reprogramare" },
    { role: "assistant", source: "reception_handoff", status: "open", note: "Întrebare despre analize" },
    { role: "assistant", source: "reception_handoff", status: "done", note: "Confirmare programare" },
    { role: "physician", source: "urgency_triage", status: "open", note: "Durere toracică raportată" },
    { role: "physician", source: "followup_urgent", status: "open", note: "Control TA la 2 săptămâni" },
    { role: "physician", source: "followup_attention", status: "done", note: "Rezultate analize revizuite" },
  ];
  await runWithPracticeContext(founderCtx, async (tx) => {
    for (let i = 0; i < TASK_DEFS.length; i++) {
      const def = TASK_DEFS[i];
      const mockKey = `mock-task-${i}`;
      const existing = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.tasks where practice_id = ${practiceId} and detail ->> 'mockKey' = ${mockKey}`,
      );
      if (existing.length > 0) {
        tally("tasks", false);
        continue;
      }
      const detail = { mockKey, note: def.note };
      const physicianId = def.role === "physician" ? founderMemberId : null;
      await tx.execute(sql`
        insert into tier2.tasks (practice_id, assignee_role, physician_id, source, detail, status)
        values (${practiceId}, ${def.role}, ${physicianId}, ${def.source}, ${JSON.stringify(detail)}::jsonb, ${def.status})
      `);
      if (def.status === "done") {
        await tx.execute(sql`
          update tier2.tasks set resolved_by = ${founderMemberId}, resolved_at = now()
          where practice_id = ${practiceId} and detail ->> 'mockKey' = ${mockKey}
        `);
      }
      tally("tasks", true);
    }
  });

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log(`\nSeed summary for "${PRACTICE_NAME}" (${practiceId}):`);
  for (const [entity, { created, existing }] of Object.entries(summary)) {
    console.log(`  ${entity.padEnd(24)} created=${created} existing=${existing}`);
  }

  // ── Smoke check: every entity RLS-visible to the founder is > 0 ──────────
  const [visibleCounts, tier1Counts] = await Promise.all([
    runWithPracticeContext(founderCtx, async (tx) => {
      const [patientsN] = await rows<{ n: number }>(tx, sql`select count(*)::int n from tier2.patients`);
      const [visitsN] = await rows<{ n: number }>(tx, sql`select count(*)::int n from tier2.visits`);
      const [notesN] = await rows<{ n: number }>(tx, sql`select count(*)::int n from tier2.notes`);
      const [tasksN] = await rows<{ n: number }>(tx, sql`select count(*)::int n from tier2.tasks where status = 'open'`);
      const [conversationsN] = await rows<{ n: number }>(tx, sql`select count(*)::int n from tier2.conversations`);
      return {
        patients: patientsN.n,
        visits: visitsN.n,
        notes: notesN.n,
        openTasks: tasksN.n,
        conversations: conversationsN.n,
      };
    }),
    db1
      .select({ n: sql<number>`count(*)::int` })
      .from(appointments)
      .where(eq(appointments.practiceId, practiceId))
      .then((r) => r[0].n),
  ]);

  console.log("\nSmoke check (founder context, must all be > 0):");
  console.log(`  patients:      ${visibleCounts.patients}`);
  console.log(`  appointments:  ${tier1Counts}`);
  console.log(`  visits:        ${visibleCounts.visits}`);
  console.log(`  notes:         ${visibleCounts.notes}`);
  console.log(`  open tasks:    ${visibleCounts.openTasks}`);
  console.log(`  conversations: ${visibleCounts.conversations}`);

  const zeroed = Object.entries({ ...visibleCounts, appointments: tier1Counts }).filter(
    ([, v]) => v === 0,
  );
  if (zeroed.length > 0) {
    console.warn(`\nWARNING: entities with 0 rows: ${zeroed.map(([k]) => k).join(", ")}`);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
