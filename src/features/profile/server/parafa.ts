"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import { normaliseParafa } from "@/lib/signing/parafa";

// The physician's parafă code (0072), edited from Profil → Date personale.
//
// §5.4: every issued document carries the issuing physician's name and parafă;
// without it documents and referrals are refused at issue time.
//
// ⚠️ SELF-SERVICE ONLY. A member sets their OWN parafă and nobody else's: it
// is the code they take clinical responsibility under, and an admin able to set
// it for someone else could issue referrals under a colleague's professional
// identity. The `eq(members.id, ctx.memberId)` below is that rule.
//
// Changing it does not alter documents already issued: those carry the code
// frozen at issue (0083).

/** The caller's parafă, or null when they are not a physician (section hidden). */
export async function getMyParafa(): Promise<{ parafa: string } | null> {
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return null;
  const [row] = await db1
    .select({ parafa: members.parafa })
    .from(members)
    .where(eq(members.id, ctx.memberId))
    .limit(1);
  return { parafa: row?.parafa ?? "" };
}

const schema = z.object({ parafa: z.string().max(64) });

export async function saveMyParafa(input: z.infer<typeof schema>) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: "Codul de parafă este invalid." };
  }
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) {
    return { ok: false as const, error: "Doar medicii au cod de parafă." };
  }

  let normalised: ReturnType<typeof normaliseParafa>;
  try {
    normalised = normaliseParafa(parsed.data.parafa);
  } catch (err) {
    return { ok: false as const, error: (err as Error).message };
  }

  await db1
    .update(members)
    .set({ parafa: normalised.value })
    .where(eq(members.id, ctx.memberId));

  return { ok: true as const, parafa: normalised.value ?? "", warning: normalised.warning };
}
