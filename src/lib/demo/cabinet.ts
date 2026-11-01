import "server-only";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { and, eq, isNull, or, sql, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";

import { memberAccess } from "@/features/members/access";
import type { PracticeContext } from "@/lib/auth/context";
import { isSuperAdmin } from "@/lib/auth/platform-capabilities";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import {
  DEMO_CABINET_NAME,
  DEMO_PERSONAS,
  DEMO_PERSONA_COOKIE,
  personaByKey,
  personaClerkId,
  type DemoPersonaIds,
} from "@/lib/demo/personas";
import { DEMO_SEED_VERSION, seedDemoCabinet } from "@/lib/demo/seed";

// Demo cabinets, demo deployment only (docs/plans/cabinet-demo.md §Step 3–4).
//
// Who gets which cabinet:
//   active Clerk organization  → that organization's demo cabinet
//   no organization, staff     → a personal demo cabinet
//   no organization, prospect  → a personal demo cabinet until it expires
//   anyone else                → no access ("DemoAccessError")
//
// The visitor never acts as themselves: the returned context is one of the
// five personas, chosen with the nm_demo_persona cookie. The real Clerk user
// id stays on the context, so every audit row still names the real person.

export class DemoAccessError extends Error {
  constructor(message = "Nu aveți acces la un cabinet demo.") {
    super(message);
    this.name = "DemoAccessError";
  }
}

/** The cabinet is being seeded by another request; show "Pregătim…". */
export class DemoPreparingError extends Error {
  constructor() {
    super("Cabinetul demo se pregătește.");
    this.name = "DemoPreparingError";
  }
}

type DemoAccess = { kind: "staff" | "prospect"; expiresAt?: string; phone?: string };

/** Clerk user metadata `demoAccess`, written by the real app. */
const demoAccessFor = cache((userId: string) => readDemoAccess(userId));

async function readDemoAccess(userId: string): Promise<DemoAccess | null> {
  if (isSuperAdmin(userId)) return { kind: "staff" };
  const clerk = await clerkClient();
  // A revoked or expired prospect's Clerk user is deleted while their
  // session token may still be valid for a minute: no user, no access.
  const user = await clerk.users.getUser(userId).catch(() => null);
  if (!user) return null;
  const access = (user.publicMetadata as { demoAccess?: DemoAccess } | undefined)?.demoAccess;
  if (!access || (access.kind !== "staff" && access.kind !== "prospect")) return null;
  if (access.expiresAt && new Date(access.expiresAt).getTime() < Date.now()) return null;
  return access;
}

/**
 * True when the signed-in visitor WAS a demo prospect whose access has ended:
 * their Clerk user was deleted (revoked, or swept after expiry) or their
 * prospect access is past its date. They get the "access ended" page with
 * the way to ask for a new link, instead of the generic no-access screen.
 */
export async function demoAccessEnded(): Promise<boolean> {
  const { userId } = await auth({ treatPendingAsSignedOut: false });
  if (!userId || isSuperAdmin(userId)) return false;
  const clerk = await clerkClient();
  try {
    const user = await clerk.users.getUser(userId);
    const access = (user.publicMetadata as { demoAccess?: DemoAccess } | undefined)?.demoAccess;
    return access?.kind === "prospect" && !!access.expiresAt && new Date(access.expiresAt).getTime() < Date.now();
  } catch (err) {
    return (err as { status?: number }).status === 404;
  }
}

/** The owner key of the caller's demo cabinet, or null when they have none. */
export async function demoOwnerKey(): Promise<DemoOwner | null> {
  const { userId, orgId } = await auth();
  if (!userId) return null;
  if (orgId) return { key: `org:${orgId}`, label: DEMO_CABINET_NAME };
  const access = await demoAccessFor(userId);
  if (!access) return null;
  return { key: `${access.kind}:${userId}`, label: DEMO_CABINET_NAME, callerPhone: access.phone ?? null };
}

/**
 * The owner of a demo cabinet, with the phone they call the demo reception
 * number from when we know it (a prospect's demo request).
 */
export type DemoOwner = { key: string; label: string; callerPhone?: string | null };

/**
 * Is the cabinet's owner still allowed in the demo? A call to the shared demo
 * number must not land in the cabinet of a prospect whose access has ended.
 * Organization cabinets have no expiry; retired cabinets never qualify.
 */
export async function demoOwnerActive(ownerKey: string): Promise<boolean> {
  const [kind, id] = [ownerKey.slice(0, ownerKey.indexOf(":")), ownerKey.slice(ownerKey.indexOf(":") + 1)];
  if (kind === "org") return true;
  if ((kind !== "staff" && kind !== "prospect") || !id) return false;
  const access = await readDemoAccess(id);
  return access?.kind === kind;
}

const SEED_CLAIM_STALE_MS = 2 * 60_000;

/**
 * Find or create the cabinet and make sure it is seeded. Exactly one request
 * seeds (it takes the claim); concurrent ones get DemoPreparingError.
 */
export async function ensureDemoCabinet(owner: DemoOwner): Promise<{
  practiceId: string;
  personas: DemoPersonaIds;
}> {
  let [practice] = await db1
    .select({
      id: practices.id,
      seededAt: practices.demoSeededAt,
      version: practices.demoSeedVersion,
      callerPhone: practices.demoCallerPhone,
    })
    .from(practices)
    .where(eq(practices.demoOwner, owner.key))
    .limit(1);

  if (!practice) {
    await db1
      .insert(practices)
      .values({
        clerkOrgId: `demo:${owner.key}:${crypto.randomUUID().slice(0, 8)}`,
        name: owner.label,
        specialty: "cardiologie",
        demoOwner: owner.key,
        demoCallerPhone: owner.callerPhone ?? null,
        demoCallerPhoneAt: owner.callerPhone ? new Date() : null,
        subscriptionTier: "premium",
        billingStatus: "active",
        onboardingState: "active",
        cnasContracted: true,
        cnasDetails: {
          cui: "12345678",
          casCode: "CJ",
          contractNumber: "DEMO-2026-001",
          contractType: "ambulatoriu_clinic",
          environment: "test",
        },
        contactEmail: "demo@example.com",
        contactPhone: "+40700000000",
        addressLine: "Str. Exemplului 1",
        city: "Cluj-Napoca",
        county: "Cluj",
        postalCode: "400001",
      })
      .onConflictDoNothing();
    [practice] = await db1
      .select({
        id: practices.id,
        seededAt: practices.demoSeededAt,
        version: practices.demoSeedVersion,
        callerPhone: practices.demoCallerPhone,
      })
      .from(practices)
      .where(eq(practices.demoOwner, owner.key))
      .limit(1);
    if (!practice) throw new DemoAccessError("Cabinetul demo nu a putut fi creat.");
  }

  // Seeded with an older blueprint: retire it and build a fresh one (seeding
  // on top would duplicate everything; the nightly reset sweeps the old one).
  if (practice.seededAt && practice.version !== DEMO_SEED_VERSION) {
    await retireDemoCabinet(practice.id, owner.key);
    // The fresh cabinet keeps the phone the owner calls from.
    return ensureDemoCabinet({ ...owner, callerPhone: practice.callerPhone ?? owner.callerPhone });
  }

  // A cabinet created before its owner's phone was known (or before this
  // column existed) picks it up once. A phone the owner set by hand wins.
  if (!practice.callerPhone && owner.callerPhone) {
    await db1
      .update(practices)
      .set({ demoCallerPhone: owner.callerPhone, demoCallerPhoneAt: new Date() })
      .where(and(eq(practices.id, practice.id), isNull(practices.demoCallerPhone)));
  }

  const personas = await ensurePersonas(practice.id);

  if (practice.seededAt) {
    return { practiceId: practice.id, personas };
  }

  // Take the seeding claim (fresh, or stale after a crashed seed).
  const claimed = await db1
    .update(practices)
    .set({ demoSeedClaimedAt: new Date() })
    .where(
      and(
        eq(practices.id, practice.id),
        or(
          isNull(practices.demoSeedClaimedAt),
          lt(practices.demoSeedClaimedAt, new Date(Date.now() - SEED_CLAIM_STALE_MS)),
        ),
        isNull(practices.demoSeededAt),
      ),
    )
    .returning({ id: practices.id });
  if (claimed.length === 0) {
    // Another request (often the layout rendering in parallel with the page)
    // is seeding right now: wait for it rather than failing this render.
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const [row] = await db1
        .select({ seededAt: practices.demoSeededAt })
        .from(practices)
        .where(eq(practices.id, practice.id))
        .limit(1);
      if (row?.seededAt) return { practiceId: practice.id, personas };
    }
    throw new DemoPreparingError();
  }

  try {
    await seedDemoCabinet({ practiceId: practice.id, personas, today: new Date() });
    await db1
      .update(practices)
      .set({ demoSeededAt: new Date(), demoSeedVersion: DEMO_SEED_VERSION })
      .where(eq(practices.id, practice.id));
  } catch (err) {
    // Release the claim so the next visit retries.
    await db1.update(practices).set({ demoSeedClaimedAt: null }).where(eq(practices.id, practice.id));
    throw err;
  }
  return { practiceId: practice.id, personas };
}

async function ensurePersonas(practiceId: string): Promise<DemoPersonaIds> {
  await db1
    .insert(members)
    .values(
      DEMO_PERSONAS.map((p) => ({
        practiceId,
        clerkUserId: personaClerkId(practiceId, p.key),
        role: p.role,
        isAdmin: p.isAdmin,
        displayName: p.displayName,
        specialty: p.specialty,
        parafa: p.parafa,
        demoPersona: p.key,
      })),
    )
    .onConflictDoNothing();
  const rows = await db1
    .select({ id: members.id, key: members.demoPersona })
    .from(members)
    .where(and(eq(members.practiceId, practiceId), sql`${members.demoPersona} is not null`));
  const ids = Object.fromEntries(rows.map((r) => [r.key, r.id])) as DemoPersonaIds;
  for (const p of DEMO_PERSONAS) {
    if (!ids[p.key]) throw new Error(`demo persona ${p.key} missing`);
  }
  return ids;
}

/** The practice context inside a demo cabinet: the active persona. */
export async function getDemoPracticeContext(): Promise<PracticeContext> {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthenticated or no active practice");
  const owner = await demoOwnerKey();
  if (!owner) throw new DemoAccessError();
  const { practiceId, personas } = await ensureDemoCabinet(owner);
  const jar = await cookies();
  const persona = personaByKey(jar.get(DEMO_PERSONA_COOKIE)?.value);
  const memberId = personas[persona.key];
  // Role and admin flag come from the member row, like the real app: an
  // admin may change them on Organizație → Membri.
  const [row] = await db1
    .select({ role: members.role, isAdmin: members.isAdmin, adminUntil: members.adminUntil, status: members.status })
    .from(members)
    .where(eq(members.id, memberId));
  // Suspension and lapsed admin grants apply to personas too (#178).
  const access = row ? memberAccess(row) : { isAdmin: persona.isAdmin };
  return {
    practiceId,
    memberId,
    isAdmin: access.isAdmin,
    clinicalRole: (row?.role ?? persona.role) as ClinicalRole,
    clerkUserId: userId,
  };
}

/**
 * "Resetează acum": retire this cabinet (the nightly reset sweeps it) and
 * let the next request build a fresh one for the same owner.
 */
export async function retireDemoCabinet(practiceId: string, ownerKey: string): Promise<void> {
  await db1
    .update(practices)
    .set({ demoOwner: `retired:${crypto.randomUUID()}` })
    .where(and(eq(practices.id, practiceId), eq(practices.demoOwner, ownerKey)));
}
