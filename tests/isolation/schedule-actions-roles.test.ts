import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #4 (spec #1, D19): every calendar action checks the right to
// schedule on the server. An admin without a clinical role schedules like
// reception; a member with no role and no admin right is refused even when
// calling the action directly.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const {
  bookAppointment,
  cancelAppointment,
  confirmAppointment,
  getCalendarData,
  rescheduleAppointment,
} = await import("@/features/schedule/server/actions");

let practiceId = "";
let physicianId = "";
let visitTypeId = "";
const ids: Record<"physician" | "pureAdmin" | "noRole" | "receptionist" | "assistant", string> = {
  physician: "",
  pureAdmin: "",
  noRole: "",
  receptionist: "",
  assistant: "",
};

const as = (who: keyof typeof ids, isAdmin: boolean, clinicalRole: PracticeContext["clinicalRole"]) => {
  state.ctx = { practiceId, memberId: ids[who], isAdmin, clinicalRole };
};
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_roles_${randomUUID().slice(0, 12)}`, name: "Cabinet Roluri", specialty: "cardiologie" })
    .returning({ id: practices.id });
  practiceId = p.id;
  const add = async (role: "physician" | "assistant" | "receptionist" | "none", isAdmin: boolean, displayName: string) =>
    (
      await db1
        .insert(members)
        .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, isAdmin, displayName })
        .returning({ id: members.id })
    )[0].id;
  ids.physician = await add("physician", false, "Dr. Roluri");
  ids.pureAdmin = await add("none", true, "Admin Recepție");
  ids.noRole = await add("none", false, "Fără rol");
  ids.receptionist = await add("receptionist", false, "Recepție");
  ids.assistant = await add("assistant", false, "Asistentă");
  physicianId = ids.physician;
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId, name: "Consultație", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  visitTypeId = vt.id;
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId, memberId: physicianId, weekday, startTime: "00:00", endTime: "23:59" });
  }
});

describe("calendar actions by role", () => {
  it("refuses every calendar action for a member with no role and no admin right", async () => {
    as("physician", false, "physician");
    const startsAt = day(3);
    const booked = await bookAppointment({ visitTypeId, physicianId, startsAt, patient: { firstName: "Ana", familyName: "Rol", phone: phone(), email: "pacient@example.ro" } });
    expect(booked.ok).toBe(true);
    const appointmentId = booked.ok ? booked.appointmentId : "";

    as("noRole", false, "none");
    const results = [
      await getCalendarData({ from: day(0), to: day(10) }),
      await bookAppointment({ visitTypeId, physicianId, startsAt: day(4), patient: { firstName: "Ion", familyName: "Rol", phone: phone(), email: "pacient@example.ro" } }),
      await rescheduleAppointment({ appointmentId, startsAt: day(5) }),
      await confirmAppointment({ appointmentId }),
      await cancelAppointment({ appointmentId }),
    ];
    for (const r of results) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("FORBIDDEN");
    }

    // Nothing the refused calls asked for happened.
    const [row] = await db1
      .select({ status: appointments.status, startsAt: appointments.startsAt })
      .from(appointments)
      .where(eq(appointments.id, appointmentId));
    expect(row.status).toBe("booked");
    expect(row.startsAt.toISOString()).toBe(startsAt);
  });

  it("lets reception and an assistant book", async () => {
    for (const [who, role, offset] of [
      ["receptionist", "receptionist", 8],
      ["assistant", "assistant", 9],
    ] as const) {
      as(who, false, role);
      const booked = await bookAppointment({
        visitTypeId,
        physicianId,
        startsAt: day(offset),
        patient: { firstName: "Pacient", familyName: role, phone: phone(), email: "pacient@example.ro" },
      });
      expect(booked.ok, role).toBe(true);
    }
  });

  it("lets an admin without a clinical role read, book, move, confirm and cancel", async () => {
    as("pureAdmin", true, "none");
    expect((await getCalendarData({ from: day(0), to: day(20) })).ok).toBe(true);
    const booked = await bookAppointment({ visitTypeId, physicianId, startsAt: day(6), patient: { firstName: "Dana", familyName: "Admin", phone: phone(), email: "pacient@example.ro" } });
    expect(booked.ok).toBe(true);
    const appointmentId = booked.ok ? booked.appointmentId : "";
    expect((await rescheduleAppointment({ appointmentId, startsAt: day(7) })).ok).toBe(true);
    expect((await confirmAppointment({ appointmentId })).ok).toBe(true);
    expect((await cancelAppointment({ appointmentId })).ok).toBe(true);
  });
});
