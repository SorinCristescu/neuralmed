import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import {
  bookingSummary,
  commitStagedAction,
  stageAction,
} from "@/features/reception/server/staging";
import { hashCaller } from "@/features/reception/server/telephony";
import { systemPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  memberAvailability,
  members,
  practices,
  stagedAction,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Brief §11 acceptance criteria that need the real database:
//   * NO SILENT WRITE — a staged action alone never touches the calendar,
//     and committing without explicit confirmation is impossible;
//   * single-step commit is impossible (there is no write path that does not
//     go through a staged row);
//   * ISOLATION — cabinet A cannot commit against cabinet B.

const PHONE = "+40740555001";

async function seedCabinet(label: string) {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_stage_${suffix}`,
      name: `Cabinet ${label}`,
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: `Dr. ${label}`,
    })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId: practice.id,
      name: "Consultație",
      specialty: "cardiologie",
      durationMin: 30,
      active: true,
    })
    .returning({ id: visitTypes.id });
  // Slots need weekly availability, or nothing is bookable at all.
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({
      practiceId: practice.id,
      memberId: doc.id,
      weekday,
      startTime: "08:00:00",
      endTime: "18:00:00",
    });
  }
  return { practiceId: practice.id, physicianId: doc.id, visitTypeId: vt.id };
}

/** A slot comfortably in the future, inside the seeded 08:00–18:00 window. */
function futureSlot(offsetDays = 3): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  d.setUTCHours(9, 0, 0, 0);
  return d.toISOString();
}

describe("staged writes (Invariant #3 — no silent write)", () => {
  let cabinet: Awaited<ReturnType<typeof seedCabinet>>;

  beforeEach(async () => {
    cabinet = await seedCabinet("Stage");
  });

  it("staging alone writes NOTHING to the calendar", async () => {
    const startsAt = futureSlot();
    const staged = await stageAction({
      practiceId: cabinet.practiceId,
      sessionId: null,
      patientPhone: PHONE,
      kind: "booking",
      payload: {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt,
        patientName: "Ion Testescu",
      },
      summary: bookingSummary({
        patientName: "Ion Testescu",
        physicianName: "Dr. Stage",
        visitTypeName: "Consultație",
        startsAt,
      }),
    });
    expect(staged.committed).toBe(false);

    const rows = await db1
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practiceId, cabinet.practiceId));
    expect(rows).toHaveLength(0);
  });

  it("refuses to commit without explicit patient confirmation", async () => {
    const startsAt = futureSlot(4);
    const staged = await stageAction({
      practiceId: cabinet.practiceId,
      sessionId: null,
      patientPhone: PHONE,
      kind: "booking",
      payload: {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt,
        patientName: "Ion Testescu",
      },
      summary: "…",
    });

    const refused = await commitStagedAction({
      ctx: systemPracticeContext(cabinet.practiceId),
      patientPhone: PHONE,
      stagedId: staged.stagedId,
      patientConfirmed: false,
    });
    expect(refused.ok).toBe(false);

    const rows = await db1
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practiceId, cabinet.practiceId));
    expect(rows).toHaveLength(0);

    // …and the refusal must not have consumed the staged row.
    const [row] = await db1
      .select({ committedAt: stagedAction.committedAt })
      .from(stagedAction)
      .where(eq(stagedAction.id, staged.stagedId));
    expect(row.committedAt).toBeNull();
  });

  it("commits exactly once, even if the model calls commit twice", async () => {
    const startsAt = futureSlot(5);
    const staged = await stageAction({
      practiceId: cabinet.practiceId,
      sessionId: null,
      patientPhone: PHONE,
      kind: "booking",
      payload: {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt,
        patientName: "Ion Testescu",
      },
      summary: "…",
    });
    const ctx = systemPracticeContext(cabinet.practiceId);

    const first = await commitStagedAction({
      ctx,
      patientPhone: PHONE,
      stagedId: staged.stagedId,
      patientConfirmed: true,
    });
    expect(first.ok).toBe(true);

    const second = await commitStagedAction({
      ctx,
      patientPhone: PHONE,
      stagedId: staged.stagedId,
      patientConfirmed: true,
    });
    expect(second.ok).toBe(false); // already used

    const rows = await db1
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practiceId, cabinet.practiceId));
    expect(rows).toHaveLength(1);
  });

  it("binds the staged action to the caller — another phone cannot commit it", async () => {
    const startsAt = futureSlot(6);
    const staged = await stageAction({
      practiceId: cabinet.practiceId,
      sessionId: null,
      patientPhone: PHONE,
      kind: "booking",
      payload: {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt,
        patientName: "Ion Testescu",
      },
      summary: "…",
    });

    const stolen = await commitStagedAction({
      ctx: systemPracticeContext(cabinet.practiceId),
      patientPhone: "+40740999999",
      stagedId: staged.stagedId,
      patientConfirmed: true,
    });
    expect(stolen.ok).toBe(false);
  });

  it("cabinet A cannot commit cabinet B's staged action (Invariant #5)", async () => {
    const other = await seedCabinet("Other");
    const startsAt = futureSlot(7);
    const staged = await stageAction({
      practiceId: other.practiceId,
      sessionId: null,
      patientPhone: PHONE,
      kind: "booking",
      payload: {
        visitTypeId: other.visitTypeId,
        physicianId: other.physicianId,
        startsAt,
        patientName: "Ion Testescu",
      },
      summary: "…",
    });

    const crossed = await commitStagedAction({
      // Cabinet A's context against cabinet B's staged row.
      ctx: systemPracticeContext(cabinet.practiceId),
      patientPhone: PHONE,
      stagedId: staged.stagedId,
      patientConfirmed: true,
    });
    expect(crossed.ok).toBe(false);

    const rows = await db1
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practiceId, other.practiceId));
    expect(rows).toHaveLength(0);
  });

  it("stores the phone as a hash, never in the clear", async () => {
    const startsAt = futureSlot(8);
    const staged = await stageAction({
      practiceId: cabinet.practiceId,
      sessionId: null,
      patientPhone: PHONE,
      kind: "booking",
      payload: {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt,
        patientName: "Ion Testescu",
      },
      summary: "…",
    });
    const [row] = await db1
      .select({ hash: stagedAction.patientPhoneHash })
      .from(stagedAction)
      .where(eq(stagedAction.id, staged.stagedId));
    expect(row.hash).toBe(hashCaller(PHONE));
    expect(row.hash).not.toContain("40740555001");
  });
});
