import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";
import { registerPatient, searchPatients } from "@/features/patients/server/identity";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";

// Ticket #7 (spec #1, D2/D4): one Potrivirea pacientului for every entry.
// The phone alone never decides, a bare record is never renamed, and a name
// is found in any order and without diacritics.

let ctx: PracticeContext;
let physicianId = "";
let visitTypeId = "";
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_match_${randomUUID().slice(0, 12)}`, name: "Cabinet Potrivire", specialty: "pediatrie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" })
    .returning({ id: members.id });
  const [phys] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Potrivire", specialty: "pediatrie" })
    .returning({ id: members.id });
  physicianId = phys.id;
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație", specialty: "pediatrie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  visitTypeId = vt.id;
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: physicianId, weekday, startTime: "00:00", endTime: "23:59" });
  }
  ctx = { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "receptionist" };
});

async function nameOf(id: string): Promise<string> {
  return runWithPracticeContext(ctx, async (tx) => {
    const [row] = (await tx.execute(sql`select full_name from tier2.patients where id = ${id}`)) as unknown as {
      full_name: string;
    }[];
    return row.full_name;
  });
}

describe("Potrivirea pacientului", () => {
  it("puts the mother and the child on the same phone on separate records", async () => {
    const shared = phone();
    const mother = await registerPatient(ctx, { name: "Elena Pop", firstName: "Elena", familyName: "Pop", phone: shared, email: "elena.pop@example.ro" }, { whenUnsure: "ask" });
    expect(mother.kind).toBe("created");

    const child = { name: "Maria Pop", firstName: "Maria", familyName: "Pop", phone: shared, email: "maria.pop@example.ro" };
    const asked = await registerPatient(ctx, child, { whenUnsure: "ask" });
    expect(asked.kind).toBe("ask");
    if (asked.kind !== "ask" || mother.kind !== "created") return;
    expect(asked.reason).toBe("same-phone");
    expect(asked.candidates.map((c) => c.id)).toEqual([mother.id]);

    const created = await registerPatient(ctx, child, { whenUnsure: "ask", confirmedNew: true });
    expect(created.kind).toBe("created");
    if (created.kind !== "created") return;
    expect(created.id).not.toBe(mother.id);
    expect(await nameOf(mother.id)).toBe("Elena Pop");
    expect(await nameOf(created.id)).toBe("Maria Pop");

    // Next time, the child's own name finds the child.
    const again = await registerPatient(ctx, { ...child, name: "Pop Maria" }, { whenUnsure: "ask" });
    expect(again).toMatchObject({ kind: "existing", id: created.id });
  });

  it("never renames a bare record booked under another name", async () => {
    const shared = phone();
    const ion = await registerPatient(ctx, { name: "Ion Rusu", phone: shared }, { whenUnsure: "create" });
    expect(ion.kind).toBe("created");
    if (ion.kind !== "created") return;

    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 2 * 86_400_000),
      patient: { name: "Dana Rusu", firstName: "Dana", familyName: "Rusu", phone: shared, whenUnsure: "ask" },
      channel: "staff",
    });
    expect(booked.ok).toBe(false);
    if (!booked.ok) {
      expect(booked.error.code).toBe("CONFIRM_PATIENT");
      expect(booked.error.candidates?.map((c) => c.fullName)).toEqual(["Ion Rusu"]);
    }
    expect(await nameOf(ion.id)).toBe("Ion Rusu");

    // The AI does not ask: it makes a new record, and Ion keeps his name.
    const ai = await registerPatient(ctx, { name: "Dana Rusu", phone: shared }, { whenUnsure: "create" });
    expect(ai.kind).toBe("created");
    expect(await nameOf(ion.id)).toBe("Ion Rusu");
  });

  it("books the patient chosen in the calendar", async () => {
    const chosen = await registerPatient(ctx, { name: "Vlad Ene", phone: phone(), email: "vlad.ene@example.ro" }, { whenUnsure: "ask" });
    if (chosen.kind !== "created") throw new Error("setup");
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 3 * 86_400_000),
      patient: { patientId: chosen.id },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    const [row] = (await db1.execute(sql`
      select patient_ref from tier1.appointments where id = ${booked.ok ? booked.appointmentId : ""}
    `)) as unknown as { patient_ref: string }[];
    expect(row.patient_ref).toBe(chosen.id);
  });

  it("finds a name in another order, without diacritics, with a slip, and by any phone spelling", async () => {
    const tel = phone();
    const stefan = await registerPatient(
      ctx,
      { name: "Ștefan Popescu", firstName: "Ștefan", familyName: "Popescu", phone: tel, email: "stefan.popescu@example.ro" },
      { whenUnsure: "ask" },
    );
    if (stefan.kind !== "created") throw new Error("setup");
    for (const q of ["popescu stefan", "Stefan", "Popesu", `0${tel.slice(3, 7)}`, tel.slice(0, 6)]) {
      const found = await searchPatients(ctx, q);
      expect(found.map((p) => p.id), q).toContain(stefan.id);
    }
  });

  it("gives every new patient its link to the cabinet", async () => {
    const created = await registerPatient(ctx, { name: "Irina Lupu", phone: phone() }, { whenUnsure: "create" });
    if (created.kind !== "created") throw new Error("setup");
    const rows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select practice_id from tier2.practice_patient where patient_id = ${created.id}
      `)) as unknown as { practice_id: string }[],
    );
    expect(rows.map((r) => r.practice_id)).toEqual([ctx.practiceId]);
  });
});
