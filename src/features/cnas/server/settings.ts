"use server";

import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { type CnasDetails } from "@/features/cnas/details";
import { cnasDetailsSchema } from "@/features/cnas/details-schema";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices, signingCredential } from "@/lib/db/tier1/schema";

// Setări cabinet → CNAS și semnătură. Admin only: the CNAS contract and the
// certificates registered on the practice's CUI are business configuration.
//
// What a cabinet needs before it can work with CNAS (signing plan):
//   1. contract data (CUI, CAS code, contract number and type)
//   2. a parafă for every physician
//   3. a qualified certificate per physician, registered at the CAS on this CUI
//   4. the CAS activation key for the software, entered in the local agent
// Item 3 is done per physician in Profil → Certificatul meu through a paired
// workstation (0084); item 4 is entered in the agent itself.

export type CnasSettings = {
  contracted: boolean;
  details: CnasDetails;
  physicians: { id: string; name: string; parafa: string | null }[];
  credentials: {
    id: string;
    memberId: string | null;
    memberName: string | null;
    provider: string;
    credentialType: string;
    subject: string | null;
    validTo: string | null;
    status: string;
    registeredTest: boolean;
    registeredProd: boolean;
  }[];
};

export async function getCnasSettings(): Promise<CnasSettings | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;

  const [practice, physicians, credentials] = await Promise.all([
    db1.query.practices.findFirst({
      where: eq(practices.id, ctx.practiceId),
      columns: { cnasContracted: true, cnasDetails: true },
    }),
    db1
      .select({ id: members.id, name: members.displayName, parafa: members.parafa })
      .from(members)
      .where(and(eq(members.practiceId, ctx.practiceId), eq(members.role, "physician")))
      .orderBy(asc(members.displayName)),
    db1
      .select({
        id: signingCredential.id,
        memberId: signingCredential.memberId,
        memberName: members.displayName,
        provider: signingCredential.provider,
        credentialType: signingCredential.credentialType,
        subject: signingCredential.certificateSubject,
        validTo: signingCredential.validTo,
        status: signingCredential.status,
        registration: signingCredential.cnasRegistration,
      })
      .from(signingCredential)
      .leftJoin(members, eq(members.id, signingCredential.memberId))
      .where(eq(signingCredential.practiceId, ctx.practiceId))
      .orderBy(asc(signingCredential.validTo)),
  ]);
  if (!practice) return null;

  const parsed = cnasDetailsSchema.safeParse(practice.cnasDetails ?? {});
  return {
    contracted: practice.cnasContracted,
    details: parsed.success ? parsed.data : cnasDetailsSchema.parse({}),
    physicians,
    credentials: credentials.map((c) => {
      const reg = (c.registration ?? {}) as Record<string, { status?: string } | undefined>;
      return {
        id: c.id,
        memberId: c.memberId,
        memberName: c.memberName,
        provider: c.provider,
        credentialType: c.credentialType,
        subject: c.subject,
        validTo: c.validTo,
        status: c.status,
        registeredTest: reg.test?.status === "registered",
        registeredProd: reg.prod?.status === "registered",
      };
    }),
  };
}

const saveSchema = z.object({
  contracted: z.boolean(),
  details: cnasDetailsSchema,
});

export async function saveCnasSettings(input: z.infer<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false as const, error: first?.message ?? "Date CNAS invalide." };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return { ok: false as const, error: "Doar administratorul configurează CNAS." };
  }

  await db1
    .update(practices)
    .set({
      cnasContracted: parsed.data.contracted,
      cnasDetails: parsed.data.contracted ? parsed.data.details : null,
    })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true as const };
}
