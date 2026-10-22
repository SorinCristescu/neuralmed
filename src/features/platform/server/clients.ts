import "server-only";

import { asc, desc, eq, sql } from "drizzle-orm";

import { realPracticeSql } from "@/features/platform/realPractices";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  members,
  practices,
} from "@/lib/db/tier1/schema";

// Platform HQ reads tier1 UNSCOPED — no practiceId filter — because staff see
// every client. tier1 has no PHI; a tier2 query from this connection would
// fail in the database. These functions must never import db2.

export type ClientRow = {
  id: string;
  name: string;
  specialty: string;
  onboardingState: string;
  subscriptionTier: string;
  contactEmail: string | null;
  contactPhone: string | null;
  city: string | null;
  county: string | null;
  memberCount: number;
  createdAt: Date;
  /** 0103: Platform → Clienți switches — may this cabinet use Twilio voice / WhatsApp. */
  voiceEnabled: boolean;
  whatsappEnabled: boolean;
};

// Platform → Clienți: real cabinets only — test fixtures stay in the
// database but out of the list (realPractices.ts).
export async function listClients(): Promise<ClientRow[]> {
  return db1
    .select({
      id: practices.id,
      name: practices.name,
      specialty: practices.specialty,
      onboardingState: practices.onboardingState,
      subscriptionTier: practices.subscriptionTier,
      contactEmail: practices.contactEmail,
      contactPhone: practices.contactPhone,
      city: practices.city,
      county: practices.county,
      // The outer reference MUST be fully qualified. Interpolating
      // ${practices.id} renders a bare "id", which Postgres resolves against
      // the subquery's innermost scope first — and tier1.members also has an
      // `id`, so it silently became `m.practice_id = m.id` and counted zero
      // for every practice. No error, just a wrong number.
      // ${practices} renders "tier1"."practices", so the reference cannot be
      // captured by the inner scope.
      memberCount: sql<number>`(SELECT count(*)::int FROM ${members} m WHERE m.practice_id = ${practices}."id")`,
      createdAt: practices.createdAt,
      voiceEnabled: practices.voiceEnabled,
      whatsappEnabled: practices.whatsappEnabled,
    })
    .from(practices)
    .where(realPracticeSql)
    .orderBy(desc(practices.createdAt));
}

export type CabinetTelephonyRow = typeof cabinetTelephony.$inferSelect;

export type ClientDetail = {
  practice: typeof practices.$inferSelect;
  telephony: CabinetTelephonyRow | null;
  members: {
    id: string;
    displayName: string;
    role: string;
    isAdmin: boolean;
    specialty: string | null;
  }[];
};

export async function getClient(id: string): Promise<ClientDetail | null> {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, id),
  });
  if (!practice) return null;

  const team = await db1
    .select({
      id: members.id,
      displayName: members.displayName,
      role: members.role,
      isAdmin: members.isAdmin,
      specialty: members.specialty,
    })
    .from(members)
    .where(eq(members.practiceId, id))
    .orderBy(asc(members.createdAt));

  const [telephony] = await db1
    .select()
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, id))
    .limit(1);

  return { practice, telephony: telephony ?? null, members: team };
}
