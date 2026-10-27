import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { PROFILE_KEY, PROPOSED_KEY, type PatientProfile } from "@/features/portal/patient-profile";
import { deliverProfile, saveProfile, type ProfileStore } from "@/features/portal/server/profile";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Ticket #85: an account made on neuralmed.io fills in its profile once. When
// a cabinet's Pacient is linked to it, the profile reaches that cabinet as a
// Propunere de modificare (only what differs from the Fișă), once per record;
// a Persoană în grijă never receives the holder's profile.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `profil_${randomUUID().slice(0, 8)}@example.com`;

async function cabinet(name: string): Promise<PracticeContext> {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pp_${randomUUID().slice(0, 12)}`, name, specialty: "familie" }).returning({ id: practices.id });
  return { practiceId: p.id, memberId: randomUUID(), isAdmin: false, clinicalRole: "physician" };
}

async function patient(at: PracticeContext, fullName: string, email: string | null, extra: { phone?: string; dateOfBirth?: string } = {}) {
  const id = randomUUID();
  const [first, ...rest] = fullName.split(" ");
  await runWithPracticeContext(at, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, first_name, family_name, full_name, email, phone, date_of_birth, created_by_practice_id)
      values (${id}, ${first}, ${rest.join(" ")}, ${fullName}, ${email}, ${extra.phone ?? null},
              ${extra.dateOfBirth ?? null}::date, ${at.practiceId})
    `),
  );
  return id;
}

/** The account's metadata, as Clerk would keep it (merged on write). */
function memoryStore(initial: Record<string, unknown> = {}) {
  const meta: Record<string, unknown> = { ...initial };
  const store: ProfileStore = {
    write: async (_id, patch) => {
      Object.assign(meta, patch);
    },
  };
  return { meta, store };
}

const proposals = (patientId: string) =>
  admin`select practice_id, payload from tier2.patient_proposed_update where patient_id = ${patientId} order by created_at`;

const profile: PatientProfile = {
  firstName: "Ana",
  familyName: "Popescu",
  dateOfBirth: "1985-03-12",
  phone: "0722111222",
  addressLine: "Str. Lungă 3",
  addressCity: "Brașov",
  addressCounty: "Brașov",
};

describe("the profile of an account made on neuralmed.io (#85)", () => {
  it("is saved once, and reaches every cabinet of the holder as a proposal of what differs", async () => {
    const email = mail();
    const [a, b] = [await cabinet("Familie PP"), await cabinet("Cardio PP")];
    const atA = await patient(a, "Ana Popescu", email, { dateOfBirth: "1985-03-12" });
    const atB = await patient(b, "Ana Popescu", email);
    const ctx: PatientPortalContext = { clerkUserId: `user_pp_${randomUUID().slice(0, 12)}`, email };

    const { meta, store } = memoryStore();
    expect(await saveProfile(ctx.clerkUserId, profile, store)).toMatchObject({ ok: true });
    expect(await deliverProfile(ctx, meta, store)).toBe(2);

    const [pa] = await proposals(atA);
    expect(pa.practice_id).toBe(a.practiceId);
    expect(pa.payload).toMatchObject({ source: "portal_profile", phone: "+40722111222", addressCity: "Brașov" });
    const [pb] = await proposals(atB);
    expect(pb.payload).toMatchObject({ source: "portal_profile", dateOfBirth: "1985-03-12" });

    // Once per record: the next visit sends nothing.
    expect(meta[PROPOSED_KEY]).toEqual(expect.arrayContaining([atA, atB]));
    expect(await deliverProfile(ctx, meta, store)).toBe(0);
    expect(await proposals(atA)).toHaveLength(1);
  });

  it("sends a correction again when the profile changes", async () => {
    const email = mail();
    const at = await cabinet("Corectură PP");
    const id = await patient(at, "Ana Popescu", email);
    const ctx: PatientPortalContext = { clerkUserId: `user_pp_${randomUUID().slice(0, 12)}`, email };
    const { meta, store } = memoryStore();
    await saveProfile(ctx.clerkUserId, profile, store);
    await deliverProfile(ctx, meta, store);

    await saveProfile(ctx.clerkUserId, { ...profile, phone: "0733999888" }, store);
    expect(meta[PROPOSED_KEY]).toEqual([]);
    expect(await deliverProfile(ctx, meta, store)).toBe(1);
    expect((await proposals(id)).map((p) => (p.payload as { phone: string }).phone)).toEqual(["+40722111222", "+40733999888"]);
  });

  it("proposes nothing when the Fișă already says the same", async () => {
    const email = mail();
    const at = await cabinet("La fel PP");
    const id = await patient(at, "Ana Popescu", email, { phone: "+40722111222", dateOfBirth: "1985-03-12" });
    const ctx: PatientPortalContext = { clerkUserId: `user_pp_${randomUUID().slice(0, 12)}`, email };
    const { meta, store } = memoryStore();
    await saveProfile(ctx.clerkUserId, { ...profile, addressLine: "", addressCity: "", addressCounty: "" }, store);
    expect(await deliverProfile(ctx, meta, store)).toBe(0);
    expect(await proposals(id)).toHaveLength(0);
  });

  it("never sends the holder's profile to a Persoană în grijă", async () => {
    const email = mail();
    const at = await cabinet("Familie grijă PP");
    const holder = await patient(at, "Ana Popescu", email, { dateOfBirth: "1985-03-12" });
    const child = await patient(at, "Matei Popescu", null, { dateOfBirth: "2018-05-05" });
    const ctx: PatientPortalContext = { clerkUserId: `user_pp_${randomUUID().slice(0, 12)}`, email };
    await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
                values (${ctx.clerkUserId}, ${child}, 'care', 'staff')`;
    const { meta, store } = memoryStore();
    await saveProfile(ctx.clerkUserId, profile, store);
    await deliverProfile(ctx, meta, store);
    expect(await proposals(holder)).toHaveLength(1);
    expect(await proposals(child)).toHaveLength(0);
  });

  it("refuses a profile without a name, a birth date or a phone", async () => {
    const { meta, store } = memoryStore();
    expect(await saveProfile("user_x", { ...profile, dateOfBirth: "" }, store)).toEqual({ ok: false, error: "Alegeți data nașterii." });
    expect(meta[PROFILE_KEY]).toBeUndefined();
  });
});
