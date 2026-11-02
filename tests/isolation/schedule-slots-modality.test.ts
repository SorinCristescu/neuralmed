import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { listSlots } from "@/features/schedule/server/slots";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Telemedicina (#252, Q-A3): each schedule interval serves the cabinet, video
// or both. A video visit type finds hours only in Video and Ambele intervals;
// an in-cabinet one only in La cabinet and Ambele.

async function clinic() {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_slotmod_${randomUUID().slice(0, 12)}`, name: "Cabinet Moduri", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Mod", specialty: "cardiologie" })
    .returning({ id: members.id });
  const [office] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "La cabinet", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const [video] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Video", specialty: "cardiologie", durationMin: 30, modality: "video", priceCents: 20000 })
    .returning({ id: visitTypes.id });
  // Mornings in the cabinet, afternoons on video, evenings both — every day.
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values([
      { practiceId: p.id, memberId: doc.id, weekday, startTime: "08:00", endTime: "10:00", modality: "office" },
      { practiceId: p.id, memberId: doc.id, weekday, startTime: "14:00", endTime: "16:00", modality: "video" },
      { practiceId: p.id, memberId: doc.id, weekday, startTime: "18:00", endTime: "20:00", modality: "both" },
    ]);
  }
  return { practiceId: p.id, office: office.id, video: video.id };
}

/** The local (Bucharest) hours a slot list starts at. */
const hours = (slots: { startsAt: string | Date }[]) =>
  new Set(
    slots.map((s) =>
      Number(new Date(s.startsAt).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/Bucharest" })),
    ),
  );

describe("slots follow the interval's mode (#252)", () => {
  it("a video visit type gets only Video and Ambele hours; an in-cabinet one only La cabinet and Ambele", async () => {
    const c = await clinic();
    const from = new Date(Date.now() + 86_400_000);
    const to = new Date(from.getTime() + 2 * 86_400_000);
    const video = hours(await listSlots({ practiceId: c.practiceId, visitTypeId: c.video, from, to }));
    const office = hours(await listSlots({ practiceId: c.practiceId, visitTypeId: c.office, from, to }));
    expect([...video].sort()).toEqual([14, 15, 18, 19]);
    expect([...office].sort()).toEqual([18, 19, 8, 9].sort());
  });
});
