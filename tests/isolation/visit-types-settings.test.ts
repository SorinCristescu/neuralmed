import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  deleteVisitTypeForContext,
  getPricesViewForContext,
  saveVisitTypeForContext,
  setPriceDisclosureForContext,
  setVisitTypeActiveForContext,
} from "@/features/visit-types/server/settings";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Organizație › Prețuri (7.7): the visit types after onboarding, online
// booking (#87, moved here from Recepție), and «Recepția AI poate comunica
// prețurile». A used visit type is deactivated, never deleted.

let ctx: PracticeContext;
let physicianId = "";

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_vt_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Prețuri",
      specialty: "cardiologie",
      settings: { priceList: [{ label: "vechi", amountRON: 1 }] },
    })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Preț", specialty: "cardiologie" })
    .returning({ id: members.id });
  physicianId = doc.id;
  ctx = { practiceId: p.id, memberId: doc.id, isAdmin: true, clinicalRole: "physician" };
});

const input = (over: Partial<Parameters<typeof saveVisitTypeForContext>[1]> = {}) => ({
  name: "Consultație",
  specialty: "cardiologie" as const,
  durationMin: 30,
  priceCents: 30000,
  noteTemplateId: null,
  intakeTemplateId: null,
  onlineBooking: false,
  active: true,
  ...over,
});

describe("visit types in Organizație › Prețuri", () => {
  it("the admin adds and edits a visit type, online booking included", async () => {
    const created = await saveVisitTypeForContext(ctx, input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const edited = await saveVisitTypeForContext(ctx, input({ id: created.id, name: "Control", durationMin: 20, priceCents: 20050, onlineBooking: true }));
    expect(edited).toEqual({ ok: true, id: created.id });
    const view = await getPricesViewForContext(ctx);
    expect(view?.visitTypes).toEqual([
      expect.objectContaining({ id: created.id, name: "Control", durationMin: 20, priceCents: 20050, onlineBooking: true, active: true, appointmentCount: 0 }),
    ]);
  });

  it("a member who is not an administrator neither reads nor writes", async () => {
    const member = { ...ctx, isAdmin: false };
    expect(await getPricesViewForContext(member)).toBeNull();
    expect(await saveVisitTypeForContext(member, input())).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await setPriceDisclosureForContext(member, { on: true })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("another cabinet's visit type is not found", async () => {
    const [other] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_vt_${randomUUID().slice(0, 12)}`, name: "Alt cabinet", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const [foreign] = await db1
      .insert(visitTypes)
      .values({ practiceId: other.id, name: "Străin", specialty: "cardiologie" })
      .returning({ id: visitTypes.id });
    expect(await saveVisitTypeForContext(ctx, input({ id: foreign.id }))).toMatchObject({ ok: false, error: { code: "GONE" } });
    expect(await setVisitTypeActiveForContext(ctx, { id: foreign.id, active: false })).toMatchObject({ ok: false, error: { code: "GONE" } });
    expect(await deleteVisitTypeForContext(ctx, { id: foreign.id })).toMatchObject({ ok: false, error: { code: "GONE" } });
  });

  it("a used visit type is refused for deletion and can be deactivated; an unused one is deleted", async () => {
    const used = await saveVisitTypeForContext(ctx, input({ name: "Ecografie" }));
    const unused = await saveVisitTypeForContext(ctx, input({ name: "Greșit" }));
    if (!used.ok || !unused.ok) throw new Error("setup");
    const startsAt = new Date(Date.now() + 86_400_000);
    await db1.insert(appointments).values({
      practiceId: ctx.practiceId,
      physicianId,
      visitTypeId: used.id,
      patientRef: randomUUID(),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      channel: "staff",
    });

    const refused = await deleteVisitTypeForContext(ctx, { id: used.id });
    expect(refused).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    if (!refused.ok) expect(refused.error.message).toContain("Dezactivați-l");
    expect((await getPricesViewForContext(ctx))?.visitTypes.find((t) => t.id === used.id)?.appointmentCount).toBe(1);

    expect(await setVisitTypeActiveForContext(ctx, { id: used.id, active: false })).toEqual({ ok: true });
    const [row] = await db1.select({ active: visitTypes.active }).from(visitTypes).where(eq(visitTypes.id, used.id));
    expect(row.active).toBe(false);

    expect(await deleteVisitTypeForContext(ctx, { id: unused.id })).toEqual({ ok: true });
    expect(await db1.select().from(visitTypes).where(eq(visitTypes.id, unused.id))).toEqual([]);
  });

  // Telemedicina (#251, Q-P4): a video visit type is never free.
  it("a video visit type needs a price above 0, also when only the price changes", async () => {
    const free = await saveVisitTypeForContext(ctx, input({ name: "Video gratuit", modality: "video", priceCents: 0 }));
    expect(free).toMatchObject({ ok: false, error: { code: "VALIDATION", message: "O teleconsultație are un preț mai mare decât 0." } });
    const video = await saveVisitTypeForContext(ctx, input({ name: "Consultație video", modality: "video", priceCents: 25000, durationMin: 20 }));
    expect(video.ok).toBe(true);
    if (!video.ok) return;
    const zeroed = await saveVisitTypeForContext(ctx, input({ id: video.id, name: "Consultație video", priceCents: 0 }));
    expect(zeroed).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    const view = await getPricesViewForContext(ctx);
    expect(view?.visitTypes.find((v) => v.id === video.id)).toMatchObject({ modality: "video", priceCents: 25000 });
    expect(view?.telemedicine).toBe(true);
  });

  it("the price switch is stored on the cabinet and the old price list goes", async () => {
    expect((await getPricesViewForContext(ctx))?.disclosePrices).toBe(false);
    expect(await setPriceDisclosureForContext(ctx, { on: true })).toEqual({ ok: true });
    expect((await getPricesViewForContext(ctx))?.disclosePrices).toBe(true);
    const [p] = await db1.select({ settings: practices.settings }).from(practices).where(eq(practices.id, ctx.practiceId));
    expect(p.settings).toEqual({ voicePriceDisclosure: true });
  });
});
