import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { canClinical, canOpen, canSchedule, type ClinicalRole } from "@/lib/auth/capabilities";
import { isValidCnp } from "@/lib/cnp";
import { readinessForAppointments } from "@/features/onboarding/server/assign";
import { listPendingProposals } from "@/features/patients/server/declarations-review";
import { toE164 } from "@/lib/phone";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, teleconsultOutcomes, teleconsultSessions } from "@/lib/db/tier1/schema";
import { AGENDA_TOTAL, DEMO_PROFILES, DEMO_TELECONSULTS, SCRIBE_CASES, SEEN_TODAY } from "@/lib/demo/blueprint";
import { callWindow } from "@/features/telemedicine/call-window";
import { keepDemoTeleconsultOpen } from "@/lib/demo/teleconsult";
import { addDays, bucharestNow, isWorkday } from "@/lib/demo/blueprint/dates";
import { SCENARIO_PATIENTS, SHARED_DOCUMENTED_PHONES } from "@/lib/demo/blueprint/scenarios";
import { DEMO_PERSONAS, personaClerkId, type DemoPersonaIds, type DemoPersonaKey } from "@/lib/demo/personas";
import { seedDemoCabinet } from "@/lib/demo/seed";
import { listInboxForContext } from "@/features/messages/server/inbox";

// The demo cabinet seeder against a real database (docs/plans/cabinet-demo.md
// §Step 5). Two cabinets are seeded, as cabinet.ts would: one on a fixed
// Wednesday mid-morning (stable assertions), one on the real "now" (whatever
// weekday and hour the suite runs at). Both must coexist — CNPs are unique
// across ALL practices.

type Cabinet = { practiceId: string; personas: DemoPersonaIds; today: Date; ms: number };

/** The practice row + the five personas, the way ensureDemoCabinet makes them. */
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

  it("has the 54 documented patients (plus any calendar-only agenda patients)", async () => {
    for (const c of cabinets) {
      const all = await q<{ n: number }>(c, "owner", sql`select count(*)::int as n from tier2.patients`);
      expect(all[0].n).toBe(DEMO_PROFILES.length + AGENDA_TOTAL + SCENARIO_PATIENTS.length);
      const documented = await q<{ full_name: string }>(
        c,
        "owner",
        sql`select distinct p.full_name from tier2.patients p
            join tier2.visits v on v.patient_id = p.id and v.status = 'confirmed'`,
      );
      // Everyone but a first-time scribe patient (no consultation of ours yet).
      const seen = DEMO_PROFILES.filter((p) => p.visits.length > 0);
      expect(documented.map((r) => r.full_name).sort()).toEqual(seen.map((p) => `${p.firstName} ${p.familyName}`).sort());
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
        const firstVisit = DEMO_PROFILES.some((p) => `${p.firstName} ${p.familyName}` === r.full_name && p.visits.length === 0);
        expect(r.visits, r.full_name).toBeGreaterThanOrEqual(firstVisit ? 0 : 1);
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

  it("gives the scribe patients (and f01) an appointment today with their physician", async () => {
    for (const c of cabinets) {
      const today = bucharestNow(c.today).date;
      const names = await q<{ id: string; full_name: string }>(c, "owner", sql`select id, full_name from tier2.patients`);
      const idOf = new Map(names.map((r) => [r.full_name, r.id]));
      const seenToday = [...SCRIBE_CASES, ...SEEN_TODAY.map((t) => ({ ...t, fullName: DEMO_PROFILES.find((p) => p.key === t.patientKey)!.firstName + " " + DEMO_PROFILES.find((p) => p.key === t.patientKey)!.familyName }))];
      for (const s of seenToday) {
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

  it("turns telemedicine on: Dr. Ana Pop's Teleconsultații, the patients' acceptances, yesterday's journal", async () => {
    for (const c of cabinets) {
      const [practice] = await db1.select({ on: practices.telemedicineEnabled }).from(practices).where(eq(practices.id, c.practiceId));
      expect(practice.on).toBe(true);
      const [owner] = await db1
        .select({ on: members.teleconsultEnabled, passed: members.teleconsultTestPassedAt })
        .from(members)
        .where(eq(members.id, c.personas.owner));
      expect(owner.on).toBe(true);
      expect(owner.passed).not.toBeNull();

      const video = await db1
        .select({ id: appointments.id, patientRef: appointments.patientRef, physicianId: appointments.physicianId })
        .from(appointments)
        .where(and(eq(appointments.practiceId, c.practiceId), eq(appointments.modality, "video")));
      expect(video).toHaveLength(3);
      expect(video.every((v) => v.physicianId === c.personas.owner)).toBe(true);

      const accepted = await q<{ appointment_id: string; full_name: string; scribe_consent: boolean }>(
        c,
        "owner",
        sql`select a.appointment_id, p.full_name, a.scribe_consent
              from tier2.teleconsult_acceptances a join tier2.patients p on p.id = a.patient_id`,
      );
      expect(accepted.map((a) => a.appointment_id).sort()).toEqual(video.map((v) => v.id).sort());
      expect(accepted.find((a) => a.full_name === fullName(DEMO_TELECONSULTS.today.patientKey))?.scribe_consent).toBe(true);

      const outcomes = await db1.select({ outcome: teleconsultOutcomes.outcome }).from(teleconsultOutcomes).where(eq(teleconsultOutcomes.practiceId, c.practiceId));
      expect(outcomes).toEqual([{ outcome: "completed" }]);
      const journals = await q<{ outcome: string; journal: { patientName: string; physicianName: string } }>(
        c,
        "owner",
        sql`select outcome, journal from tier2.teleconsult_journals`,
      );
      expect(journals).toHaveLength(1);
      expect(journals[0].outcome).toBe("completed");
      expect(journals[0].journal.patientName).toBe(fullName(DEMO_TELECONSULTS.held.patientKey));
      expect(journals[0].journal.physicianName).toBe("Dr. Ana Pop");
    }
  });

  it("keeps today's Teleconsultație in an open call when Azi opens later in the day (demo only)", async () => {
    const c = cabinets[0]; // seeded at 10:30 on the fixed Wednesday
    const later = new Date(c.today.getTime() + 4 * 3_600_000); // 14:30
    const todays = async () => {
      const rows = await db1
        .select({ id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
        .from(appointments)
        .leftJoin(teleconsultOutcomes, eq(teleconsultOutcomes.appointmentId, appointments.id))
        .where(and(eq(appointments.practiceId, c.practiceId), eq(appointments.modality, "video"), sql`${teleconsultOutcomes.appointmentId} is null`));
      return rows.filter((r) => bucharestNow(r.startsAt).date === bucharestNow(c.today).date);
    };
    expect(callWindow((await todays())[0], later)).toBe("closed");

    // Off the demo: nothing moves.
    const before = process.env.DEMO_MODE;
    process.env.DEMO_MODE = "0";
    await keepDemoTeleconsultOpen(as(c, "owner"), later);
    expect(callWindow((await todays())[0], later)).toBe("closed");

    process.env.DEMO_MODE = "1";
    try {
      await keepDemoTeleconsultOpen(as(c, "owner"), later);
      const [moved] = await todays();
      expect(callWindow(moved, later)).toBe("open");
      // A call in progress stays where it is.
      await db1.insert(teleconsultSessions).values({
        appointmentId: moved.id,
        practiceId: c.practiceId,
        provider: "simulated",
        roomEndsAt: new Date(moved.endsAt.getTime() + 30 * 60_000),
        doctorJoinedAt: later,
      });
      const during = new Date(later.getTime() + 15 * 60_000);
      await keepDemoTeleconsultOpen(as(c, "owner"), during);
      expect((await todays())[0].startsAt).toEqual(moved.startsAt);
      // Left without closing it: once its window closed, it moves again and the old call is forgotten.
      const afterwards = new Date(later.getTime() + 2 * 3_600_000);
      await keepDemoTeleconsultOpen(as(c, "owner"), afterwards);
      const [again] = await todays();
      expect(callWindow(again, afterwards)).toBe("open");
      const sessions = await db1.select().from(teleconsultSessions).where(eq(teleconsultSessions.appointmentId, again.id));
      expect(sessions).toEqual([]);
    } finally {
      process.env.DEMO_MODE = before;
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
      expect(patients[0].n).toBe(DEMO_PROFILES.length + AGENDA_TOTAL + SCENARIO_PATIENTS.length);
      const notes = await q<{ n: number }>(c, "reception", sql`select count(*)::int as n from tier2.notes`);
      expect(notes[0].n).toBe(0);
      const labs = await q<{ n: number }>(c, "reception", sql`select count(*)::int as n from tier2.lab_results`);
      expect(labs[0].n).toBe(0);
    }
  });

  it("keeps the deliberate states: 2 draft_ready visits, pending proposals", async () => {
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
      expect(proposals[0].n).toBe(4);
    }
  });

  it("writes every patient as the app would: E.164 phone or none, valid CNP or none, a cabinet link", async () => {
    for (const c of cabinets) {
      const rows = await q<{ full_name: string; phone: string | null; cnp: string | null; cnp_valid: boolean | null; linked: boolean }>(
        c,
        "owner",
        sql`select p.full_name, p.phone, p.cnp, p.cnp_valid,
                   exists (select 1 from tier2.practice_patient pp
                           where pp.patient_id = p.id and pp.status = 'active') as linked
            from tier2.patients p`,
      );
      for (const r of rows) {
        if (r.phone !== null) expect(toE164(r.phone), r.full_name).toBe(r.phone);
        if (r.cnp !== null) {
          expect(isValidCnp(r.cnp), r.full_name).toBe(true);
          expect(r.cnp_valid, r.full_name).toBe(true);
        }
        expect(r.linked, r.full_name).toBe(true);
      }
    }
  });

  it("holds the #19 scenarios: a family on one phone, no phone, a foreign number", async () => {
    for (const c of cabinets) {
      const rows = await q<{ full_name: string; phone: string | null; legal_guardian: Record<string, string> | null }>(
        c,
        "reception",
        sql`select full_name, phone, legal_guardian from tier2.patients
            where full_name in ('Raluca Zaharia', 'Tudor Zaharia', 'Ilinca Zaharia', 'Vasile Ardelean', 'Andrei Munteanu')`,
      );
      const by = Object.fromEntries(rows.map((r) => [r.full_name, r]));
      const mother = by["Raluca Zaharia"].phone;
      expect(mother).not.toBeNull();
      for (const child of ["Tudor Zaharia", "Ilinca Zaharia"]) {
        expect(by[child].phone, child).toBe(mother);
        expect(by[child].legal_guardian, child).toEqual({ name: "Raluca Zaharia", relation: "mamă", phone: mother });
      }
      expect(by["Vasile Ardelean"].phone).toBeNull();
      expect(by["Vasile Ardelean"].legal_guardian).toBeNull();
      expect(by["Andrei Munteanu"].phone?.startsWith("+44")).toBe(true);
    }
  });

  it("holds an open Posibil duplicat and a rejected one (the twins)", async () => {
    for (const c of cabinets) {
      const pairs = await q<{ a: string; b: string; status: string; reason: string; resolved_by: string | null }>(
        c,
        "reception",
        sql`select pa.full_name as a, pb.full_name as b, d.status, d.reason, d.resolved_by
            from tier2.patient_duplicates d
            join tier2.patients pa on pa.id = d.patient_a
            join tier2.patients pb on pb.id = d.patient_b`,
      );
      const open = pairs.filter((p) => p.status === "open");
      expect(open).toHaveLength(1);
      expect([open[0].a, open[0].b].sort()).toEqual(["Maria Popescu", "Popescu Maria"]);
      const rejected = pairs.filter((p) => p.status === "rejected");
      expect(rejected).toHaveLength(1);
      expect([rejected[0].a, rejected[0].b].sort()).toEqual(["Iulian Lungu", "Iuliana Lungu"]);
      expect(rejected[0].resolved_by).toBe(c.personas.reception);
    }
  });

  it("has today's «direct» appointment with its forms in progress", async () => {
    for (const c of cabinets) {
      const direct = (await db1.execute(sql`
        select id, status, starts_at from tier1.appointments
        where practice_id = ${c.practiceId} and channel = 'direct'
      `)) as unknown as { id: string; status: string; starts_at: string }[];
      expect(direct).toHaveLength(1);
      expect(direct[0].status).toBe("confirmed");
      const [ready] = await readinessForAppointments(c.practiceId, [direct[0].id]);
      // In progress: some signed on the tablet, the rest still to do, nothing
      // left that only the cabinet can take (the badge says «În așteptare»).
      expect(ready.total).toBeGreaterThan(ready.pending);
      expect(ready.pending).toBeGreaterThan(0);
      expect(ready.inOfficeOnly).toBe(0);
    }
  });

  it("shows Recepția the identity proposals only, the Medic all of them", async () => {
    for (const c of cabinets) {
      const reception = await listPendingProposals(as(c, "reception"));
      expect(reception.length).toBe(3);
      expect(reception.every((p) => p.target === "demographics")).toBe(true);
      expect(reception.some((p) => p.payload.source === "reception_ai" && typeof p.payload.phone === "string")).toBe(true);
      const doctor = await listPendingProposals(as(c, "doctor"));
      expect(doctor.some((p) => p.target === "history")).toBe(true);
    }
  });

  it("fills the Recepție's Mesaje: threads, unread first, none for the clinical staff", async () => {
    for (const c of cabinets) {
      const inbox = await listInboxForContext(as(c, "reception"));
      expect(inbox.length).toBeGreaterThanOrEqual(4);
      expect(inbox[0].unread).toBeGreaterThan(0);
      expect(inbox.some((t) => t.unread === 0)).toBe(true);
      const admin = await listInboxForContext(as(c, "admin"));
      expect(admin.length).toBe(inbox.length);
      const doctorSees = await q<{ n: number }>(c, "doctor", sql`select count(*)::int as n from tier2.patient_messages`);
      expect(doctorSees[0].n).toBe(0);
      const future = await q<{ n: number }>(
        c,
        "reception",
        sql`select count(*)::int as n from tier2.patient_messages where created_at > ${c.today.toISOString()}::timestamptz`,
      );
      expect(future[0].n).toBe(0);
    }
  });

  it("lets the Administrator fără rol clinic schedule, never read Date clinice", async () => {
    for (const c of cabinets) {
      const admin = as(c, "admin");
      expect(admin.clinicalRole).toBe("none");
      expect(canSchedule(admin)).toBe(true);
      expect(canOpen(admin, "appointments")).toBe(true);
      expect(canClinical(admin)).toBe(false);
      const notes = await q<{ n: number }>(c, "admin", sql`select count(*)::int as n from tier2.notes`);
      expect(notes[0].n).toBe(0);
    }
  });

  it("lets two cabinets coexist: same names, different CNPs and phones", async () => {
    const [a, b] = cabinets;
    const idents = async (c: Cabinet) =>
      q<{ full_name: string; cnp: string; phone: string }>(c, "owner", sql`select full_name, cnp, phone from tier2.patients`);
    const ra = await idents(a);
    const rb = await idents(b);
    expect(ra.map((r) => r.full_name).sort()).toEqual(rb.map((r) => r.full_name).sort());
    const cnpsA = new Set(ra.map((r) => r.cnp).filter(Boolean));
    expect(rb.some((r) => r.cnp && cnpsA.has(r.cnp))).toBe(false);
    const phonesA = new Set(ra.map((r) => r.phone).filter(Boolean));
    expect(rb.some((r) => r.phone && phonesA.has(r.phone))).toBe(false);
    // One phone per patient, except the shared ones (a family, a duplicate,
    // twins) and the patient with none.
    const shared = SCENARIO_PATIENTS.filter((s) => s.phone.kind === "shared").length + Object.keys(SHARED_DOCUMENTED_PHONES).length;
    expect(new Set(ra.map((r) => r.phone)).size).toBe(ra.length - shared);
  });

  it("falls through to the next free identity slot when its own is taken", async () => {
    // Backdated: its rank (slot) is 0, which the first cabinet already holds
    // — the slot table (0106) hands it the next free one.
    const cab = await createCabinet(new Date("2000-01-01T00:00:00Z"));
    await seedDemoCabinet({ ...cab, today: FIXED_TODAY });
    const c: Cabinet = { ...cab, today: FIXED_TODAY, ms: 0 };
    const mine = await q<{ cnp: string | null }>(c, "owner", sql`select cnp from tier2.patients`);
    expect(mine).toHaveLength(DEMO_PROFILES.length + AGENDA_TOTAL + SCENARIO_PATIENTS.length);
    const first = new Set((await q<{ cnp: string }>(cabinets[0], "owner", sql`select cnp from tier2.patients`)).map((r) => r.cnp));
    expect(mine.some((r) => r.cnp && first.has(r.cnp))).toBe(false);
  });
});
