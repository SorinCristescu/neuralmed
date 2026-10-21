import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import { isValidCnp } from "@/lib/cnp";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices } from "@/lib/db/tier1/schema";
import { AGENDA_TOTAL, DEMO_PROFILES, SCRIBE_CASES } from "@/lib/demo/blueprint";
import { addDays, bucharestNow, isWorkday } from "@/lib/demo/blueprint/dates";
import { DEMO_PERSONAS, personaClerkId, type DemoPersonaIds, type DemoPersonaKey } from "@/lib/demo/personas";
import { seedDemoCabinet } from "@/lib/demo/seed";

// The demo cabinet seeder against a real database (docs/plans/cabinet-demo.md
// §Step 5). Two cabinets are seeded, as cabinet.ts would: one on a fixed
// Wednesday mid-morning (stable assertions), one on the real "now" (whatever
// weekday and hour the suite runs at). Both must coexist — CNPs are unique
// across ALL practices.

type Cabinet = { practiceId: string; personas: DemoPersonaIds; today: Date; ms: number };

/** The practice row + the four personas, the way ensureDemoCabinet makes them. */
async function createCabinet(createdAt?: Date): Promise<Omit<Cabinet, "today" | "ms">> {
  const owner = `staff:test_${randomUUID().slice(0, 8)}`;
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `demo:${owner}`,
      name: "Cabinet demo (test)",
      specialty: "cardiologie",
      demoOwner: owner,
      subscriptionTier: "premium",
      billingStatus: "active",
      onboardingState: "active",
      cnasContracted: true,
      cnasDetails: { cui: "12345678", casCode: "CJ", contractNumber: "DEMO-2026-001", contractType: "ambulatoriu_clinic", environment: "test" },
      ...(createdAt ? { createdAt } : {}),
    })
    .returning({ id: practices.id });
  const rows = await db1
    .insert(members)
    .values(
      DEMO_PERSONAS.map((p) => ({
        practiceId: practice.id,
        clerkUserId: personaClerkId(practice.id, p.key),
        role: p.role,
        isAdmin: p.isAdmin,
        displayName: p.displayName,
        specialty: p.specialty,
        parafa: p.parafa,
        demoPersona: p.key,
      })),
    )
    .returning({ id: members.id, key: members.demoPersona });
  return {
    practiceId: practice.id,
    personas: Object.fromEntries(rows.map((r) => [r.key, r.id])) as DemoPersonaIds,
  };
}

function as(c: Cabinet, key: DemoPersonaKey): PracticeContext {
  const persona = DEMO_PERSONAS.find((p) => p.key === key)!;
  return {
    practiceId: c.practiceId,
    memberId: c.personas[key],
    isAdmin: persona.isAdmin,
    clinicalRole: persona.role as ClinicalRole,
  };
}

async function q<T>(c: Cabinet, key: DemoPersonaKey, query: ReturnType<typeof sql>): Promise<T[]> {
  return runWithPracticeContext(as(c, key), async (tx) => (await tx.execute(query)) as unknown as T[]);
}

const FIXED_TODAY = new Date("2026-10-21T07:30:00Z"); // Wednesday, 10:30 in Bucharest
const cabinets: Cabinet[] = [];

const ownerKeys = DEMO_PROFILES.filter((p) => p.physician === "owner").map((p) => p.key);
const doctorKeys = DEMO_PROFILES.filter((p) => p.physician === "doctor").map((p) => p.key);
const fullName = (key: string) => {
  const p = DEMO_PROFILES.find((x) => x.key === key)!;
  return `${p.firstName} ${p.familyName}`;
};

describe("seedDemoCabinet", () => {
  beforeAll(async () => {
    for (const today of [FIXED_TODAY, new Date()]) {
      const cab = await createCabinet();
      const t0 = performance.now();
      await seedDemoCabinet({ ...cab, today });
      cabinets.push({ ...cab, today, ms: performance.now() - t0 });
    }
  }, 60_000);

  it("seeds each cabinet in well under 5 s", () => {
    for (const c of cabinets) {
      console.log(`seedDemoCabinet: ${c.ms.toFixed(0)} ms (today = ${c.today.toISOString()})`);
      expect(c.ms).toBeLessThan(5_000);
    }
  });

  it("has the 50 documented patients (plus any calendar-only agenda patients)", async () => {
    for (const c of cabinets) {
      const all = await q<{ n: number }>(c, "owner", sql`select count(*)::int as n from tier2.patients`);
      expect(all[0].n).toBe(DEMO_PROFILES.length + AGENDA_TOTAL);
      const documented = await q<{ full_name: string }>(
        c,
        "owner",
        sql`select distinct p.full_name from tier2.patients p
            join tier2.visits v on v.patient_id = p.id and v.status = 'confirmed'`,
      );
      expect(documented.map((r) => r.full_name).sort()).toEqual(DEMO_PROFILES.map((p) => `${p.firstName} ${p.familyName}`).sort());
    }
  });

  it("gives every documented patient consents (incl. audio_recording), a confirmed visit and a Fișă", async () => {
    for (const c of cabinets) {
      const rows = await q<{
        full_name: string;
        cnp: string;
        kinds: string[];
        visits: number;
        history: number;
        allergies: number;
        meds: number;
        insurance: number;
      }>(
        c,
        "owner",
        sql`select p.full_name, p.cnp,
              (select array_agg(kind order by kind) from tier2.consents k where k.patient_id = p.id and k.revoked_at is null) as kinds,
              (select count(*)::int from tier2.visits v where v.patient_id = p.id and v.status = 'confirmed') as visits,
              (select count(*)::int from tier2.patient_history_item h where h.patient_id = p.id) as history,
              (select count(*)::int from tier2.patient_allergy a where a.patient_id = p.id) as allergies,
              (select count(*)::int from tier2.patient_medication m where m.patient_id = p.id) as meds,
              (select count(*)::int from tier2.patient_insurance i where i.patient_id = p.id) as insurance
            from tier2.patients p
            where p.full_name = any(${sql.raw(`ARRAY[${DEMO_PROFILES.map((p) => `'${p.firstName} ${p.familyName}'`).join(",")}]`)})`,
      );
      expect(rows).toHaveLength(DEMO_PROFILES.length);
      for (const r of rows) {
        expect(r.kinds, r.full_name).toEqual(["audio_recording", "gdpr_contact", "gdpr_health_data"]);
        expect(r.visits, r.full_name).toBeGreaterThanOrEqual(1);
        expect(r.history, r.full_name).toBeGreaterThanOrEqual(1);
        expect(r.history + r.allergies + r.meds, r.full_name).toBeGreaterThanOrEqual(3);
        expect(r.insurance, r.full_name).toBeGreaterThanOrEqual(1);
        expect(isValidCnp(r.cnp), r.cnp).toBe(true);
      }
      // One CNAS fault on purpose (last digit 0), both parities present.
      const last = rows.map((r) => Number(r.cnp.at(-1)));
      expect(last.filter((d) => d === 0)).toHaveLength(1);
      expect(last.some((d) => d % 2 === 1)).toBe(true);
      expect(last.some((d) => d !== 0 && d % 2 === 0)).toBe(true);
    }
  });

  it("books appointments on today and every working day of the next 9, never `booked` in the past", async () => {
    for (const c of cabinets) {
      const today = bucharestNow(c.today).date;
      const rows = await db1
        .select({ startsAt: appointments.startsAt, status: appointments.status })
        .from(appointments)
        .where(eq(appointments.practiceId, c.practiceId));
      const days = new Set(rows.map((r) => bucharestNow(new Date(r.startsAt)).date));
      for (let d = 0; d <= 9; d++) {
        const date = addDays(today, d);
        if (d === 0 || isWorkday(date)) expect(days.has(date), date).toBe(true);
      }
      const bookedInPast = rows.filter((r) => r.status === "booked" && new Date(r.startsAt) < c.today);
      expect(bookedInPast).toHaveLength(0);
      // Nothing left `confirmed` before today: only today's running slot may be.
      const staleConfirmed = rows.filter(
        (r) => r.status === "confirmed" && bucharestNow(new Date(r.startsAt)).date < today,
      );
      expect(staleConfirmed).toHaveLength(0);
    }
  });

  it("gives the 4 scribe patients an appointment today with their physician", async () => {
    for (const c of cabinets) {
      const today = bucharestNow(c.today).date;
      const names = await q<{ id: string; full_name: string }>(c, "owner", sql`select id, full_name from tier2.patients`);
      const idOf = new Map(names.map((r) => [r.full_name, r.id]));
      for (const s of SCRIBE_CASES) {
        const rows = await db1
          .select({ startsAt: appointments.startsAt, status: appointments.status })
          .from(appointments)
          .where(
            and(
              eq(appointments.practiceId, c.practiceId),
              eq(appointments.patientRef, idOf.get(s.fullName)!),
              eq(appointments.physicianId, c.personas[s.physician]),
            ),
          );
        const todays = rows.filter((r) => bucharestNow(new Date(r.startsAt)).date === today);
        expect(todays, s.fullName).toHaveLength(1);
        expect(["booked", "confirmed"]).toContain(todays[0].status);
      }
    }
  });

  it("scopes notes to their physician: owner sees only his patients' notes, the doctor only hers", async () => {
    for (const c of cabinets) {
      const seen = async (key: DemoPersonaKey) =>
        new Set(
          (
            await q<{ full_name: string }>(
              c,
              key,
              sql`select distinct p.full_name from tier2.notes n join tier2.patients p on p.id = n.patient_id`,
            )
          ).map((r) => r.full_name),
        );
      const owner = await seen("owner");
      const doctor = await seen("doctor");
      expect([...owner].sort()).toEqual(ownerKeys.map(fullName).sort());
      expect([...doctor].sort()).toEqual(doctorKeys.map(fullName).sort());
      // Lab results and prescriptions follow the same rule.
      const ownerLabs = await q<{ n: number }>(c, "owner", sql`select count(*)::int as n from tier2.lab_results`);
      const doctorLabs = await q<{ n: number }>(c, "doctor", sql`select count(*)::int as n from tier2.lab_results`);
      expect(ownerLabs[0].n).toBeGreaterThan(0);
      expect(doctorLabs[0].n).toBeGreaterThan(0);
      const ownerLabPatients = await q<{ full_name: string }>(
        c,
        "owner",
        sql`select distinct p.full_name from tier2.lab_results l join tier2.patients p on p.id = l.patient_id`,
      );
      for (const r of ownerLabPatients) expect(ownerKeys.map(fullName)).toContain(r.full_name);
    }
  });

  it("lets reception read the calendar and the patients, but no notes", async () => {
    for (const c of cabinets) {
      const appts = await db1
        .select({ n: sql<number>`count(*)::int` })
        .from(appointments)
        .where(eq(appointments.practiceId, c.practiceId));
      expect(appts[0].n).toBeGreaterThan(100);
      const patients = await q<{ n: number }>(c, "reception", sql`select count(*)::int as n from tier2.patients`);
      expect(patients[0].n).toBe(DEMO_PROFILES.length + AGENDA_TOTAL);
      const notes = await q<{ n: number }>(c, "reception", sql`select count(*)::int as n from tier2.notes`);
      expect(notes[0].n).toBe(0);
      const labs = await q<{ n: number }>(c, "reception", sql`select count(*)::int as n from tier2.lab_results`);
      expect(labs[0].n).toBe(0);
    }
  });

  it("keeps the deliberate states: 2 draft_ready visits, pending proposals, draft invoices", async () => {
    for (const c of cabinets) {
      for (const key of ["owner", "doctor"] as const) {
        const drafts = await q<{ n: number; fields: number }>(
          c,
          key,
          sql`select count(distinct v.id)::int as n, count(f.id)::int as fields
              from tier2.visits v
              join tier2.note_drafts d on d.visit_id = v.id
              join tier2.transcripts t on t.visit_id = v.id
              left join tier2.visit_note_field f on f.visit_id = v.id and f.status = 'pending'
              where v.status = 'draft_ready'`,
        );
        expect(drafts[0].n, key).toBe(1);
        expect(drafts[0].fields, key).toBeGreaterThan(5);
      }
      const proposals = await q<{ n: number }>(
        c,
        "owner",
        sql`select count(*)::int as n from tier2.patient_proposed_update where status = 'pending'`,
      );
      expect(proposals[0].n).toBe(2);
      const invoices = (await db1.execute(
        sql`select count(*)::int as n from tier1.invoices where practice_id = ${c.practiceId} and status = 'draft'`,
      )) as unknown as { n: number }[];
      expect(invoices[0].n).toBeGreaterThan(0);
    }
  });

  it("lets two cabinets coexist: same names, different CNPs and phones", async () => {
    const [a, b] = cabinets;
    const idents = async (c: Cabinet) =>
      q<{ full_name: string; cnp: string; phone: string }>(c, "owner", sql`select full_name, cnp, phone from tier2.patients`);
    const ra = await idents(a);
    const rb = await idents(b);
    expect(ra.map((r) => r.full_name).sort()).toEqual(rb.map((r) => r.full_name).sort());
    const cnpsA = new Set(ra.map((r) => r.cnp));
    expect(rb.some((r) => cnpsA.has(r.cnp))).toBe(false);
    const phonesA = new Set(ra.map((r) => r.phone));
    expect(rb.some((r) => phonesA.has(r.phone))).toBe(false);
    expect(new Set(ra.map((r) => r.phone)).size).toBe(ra.length);
  });

  it("falls through to the next free identity slot when its own is taken", async () => {
    // Backdated: its rank (slot) is 0, which the first cabinet already holds
    // on the same week — the CNP unique index refuses, the seeder retries.
    const cab = await createCabinet(new Date("2000-01-01T00:00:00Z"));
    await seedDemoCabinet({ ...cab, today: FIXED_TODAY });
    const c: Cabinet = { ...cab, today: FIXED_TODAY, ms: 0 };
    const mine = await q<{ cnp: string }>(c, "owner", sql`select cnp from tier2.patients`);
    expect(mine).toHaveLength(DEMO_PROFILES.length + AGENDA_TOTAL);
    const first = new Set((await q<{ cnp: string }>(cabinets[0], "owner", sql`select cnp from tier2.patients`)).map((r) => r.cnp));
    expect(mine.some((r) => first.has(r.cnp))).toBe(false);
  });
});
