import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { canOfferTeleconsults, physicianEligibility } from "@/features/telemedicine/eligibility";
import { listTelemedicineCabinets } from "@/features/telemedicine/server/cabinets";
import {
  listTeleconsultSpecialties,
  loadTeleconsultRules,
  setTeleconsultSpecialtySwitch,
} from "@/features/telemedicine/server/specialties";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, teleconsultSpecialties, visitTypes } from "@/lib/db/tier1/schema";

// Telemedicina, the foundation (#250, migration 0143): the HG 1133 list, the
// database's own guards on the new columns, and Platformă › Cabinete.

// A Clerk-shaped org id, so Platformă › Cabinete counts the fixture as real.
const clerkOrgId = () =>
  "org_" + randomBytes(32).toString("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 27);

async function cabinet(opts: { telemedicine: boolean }) {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: clerkOrgId(),
      name: `Cabinet Tele ${randomBytes(3).toString("hex")}`,
      specialty: "cardiologie",
      telemedicineEnabled: opts.telemedicine,
      telemedicineEnabledAt: opts.telemedicine ? new Date() : null,
      telemedicineEnabledBy: opts.telemedicine ? "user_admin_tele" : null,
    })
    .returning({ id: practices.id });
  return p.id;
}

async function doctor(practiceId: string, o: { picked: boolean; tested: boolean; specialty?: string; clerkUserId?: string }) {
  const [m] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: o.clerkUserId ?? `user_${randomBytes(6).toString("hex")}`,
      role: "physician",
      isAdmin: false,
      displayName: "Dr. Test",
      specialty: o.specialty ?? "cardiologie",
      teleconsultEnabled: o.picked,
      teleconsultTestPassedAt: o.tested ? new Date() : null,
    })
    .returning();
  return m;
}

describe("telemedicine foundation (#250)", () => {
  it("lists the specialties of HG 1133/2022, one per catalogue code", async () => {
    const rows = await listTeleconsultSpecialties();
    expect(rows).toHaveLength(50);
    const byCode = new Map(rows.map((r) => [r.specialtyCode, r]));
    expect(byCode.get("cardiologie")).toMatchObject({ name: "Cardiologie", hgLetter: "d" });
    expect(byCode.get("onco_hematologie_pediatrica")?.hgLetter).toBe("t, jj");
    expect(byCode.has("medicina_estetica")).toBe(false);
  });

  it("a Platform switch changes who is eligible, and switches back", async () => {
    const before = (await loadTeleconsultRules()).find((r) => r.specialtyCode === "urologie");
    expect(before?.enabled).toBe(true);
    try {
      expect(await setTeleconsultSpecialtySwitch("urologie", "enabled", false, "user_test")).toBe(true);
      const rules = await loadTeleconsultRules();
      expect(
        physicianEligibility({ role: "physician", status: "active", specialty: "urologie" }, rules),
      ).toEqual({ ok: false, reason: "specialty_disabled" });
    } finally {
      await setTeleconsultSpecialtySwitch("urologie", "enabled", true, "user_test");
    }
    const [row] = await db1.select().from(teleconsultSpecialties).where(eq(teleconsultSpecialties.specialtyCode, "urologie"));
    expect(row.enabled).toBe(true);
    expect(await setTeleconsultSpecialtySwitch("nu_exista", "enabled", false, "user_test")).toBe(false);
  });

  it("refuses a video visit type without a price", async () => {
    const practiceId = await cabinet({ telemedicine: true });
    await expect(
      db1.insert(visitTypes).values({ practiceId, name: "Video gratuit", specialty: "cardiologie", modality: "video", priceCents: 0 }),
    ).rejects.toThrow();
    const [ok] = await db1
      .insert(visitTypes)
      .values({ practiceId, name: "Consultație video", specialty: "cardiologie", modality: "video", priceCents: 25000, durationMin: 20 })
      .returning({ modality: visitTypes.modality });
    expect(ok.modality).toBe("video");
    const [office] = await db1
      .insert(visitTypes)
      .values({ practiceId, name: "Control", specialty: "cardiologie" })
      .returning({ modality: visitTypes.modality });
    expect(office.modality).toBe("office");
  });

  it("an availability interval is in the cabinet unless said otherwise, and refuses unknown modes", async () => {
    const practiceId = await cabinet({ telemedicine: true });
    const m = await doctor(practiceId, { picked: true, tested: true });
    const [row] = await db1
      .insert(memberAvailability)
      .values({ practiceId, memberId: m.id, weekday: 0, startTime: "09:00", endTime: "13:00" })
      .returning({ modality: memberAvailability.modality });
    expect(row.modality).toBe("office");
    await expect(
      db1.insert(memberAvailability).values({ practiceId, memberId: m.id, weekday: 1, startTime: "09:00", endTime: "13:00", modality: "phone" }),
    ).rejects.toThrow();
  });

  it("Platformă › Cabinete shows the cabinets that turned it on, with doctors picked and ready", async () => {
    const on = await cabinet({ telemedicine: true });
    const off = await cabinet({ telemedicine: false });
    await doctor(on, { picked: true, tested: true, clerkUserId: "user_admin_tele" });
    await doctor(on, { picked: true, tested: false });
    await doctor(on, { picked: false, tested: false });
    const listed = await listTelemedicineCabinets();
    expect(listed.find((c) => c.practiceId === off)).toBeUndefined();
    expect(listed.find((c) => c.practiceId === on)).toMatchObject({
      doctorsPicked: 2,
      doctorsReady: 1,
      enabledByName: "Dr. Test",
    });
  });

  it("a ready doctor in a cabinet that turned it on can offer Teleconsultații", async () => {
    const practiceId = await cabinet({ telemedicine: true });
    const m = await doctor(practiceId, { picked: true, tested: true });
    const rules = await loadTeleconsultRules();
    expect(canOfferTeleconsults({ telemedicineEnabled: true }, m, rules)).toBe(true);
    const [p] = await db1.select().from(practices).where(eq(practices.id, practiceId));
    expect(p.telemedicineEnabled).toBe(true);
  });
});
