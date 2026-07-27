"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Reception-number activation (Platform → Clienți → client). A practice
// declares its reception number during onboarding, but the number only routes
// once it has actually been ported or purchased into our Twilio account —
// which is a manual ops step. This is the switch that records that step.
//
// superAdmin-only: flipping this redirects a practice's live patient traffic,
// and activating a number we do NOT own silently blackholes their reception.

async function requireSuperAdmin(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx && platformCaps(ctx).databases; // superAdmin-only capability
}

const schema = z.object({
  practiceId: z.uuid(),
  active: z.boolean(),
});

export async function setReceptionPhoneActive(input: z.infer<typeof schema>) {
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Date invalide." };
  }

  const [row] = await db1
    .select({ phone: practices.receptionPhone })
    .from(practices)
    .where(eq(practices.id, parsed.data.practiceId))
    .limit(1);
  if (!row) return { ok: false as const, message: "Cabinetul nu există." };
  if (parsed.data.active && !row.phone) {
    return {
      ok: false as const,
      message: "Cabinetul nu are un număr de recepție declarat.",
    };
  }

  try {
    await db1
      .update(practices)
      .set({ receptionPhoneActive: parsed.data.active })
      .where(eq(practices.id, parsed.data.practiceId));
  } catch {
    // Partial unique index: another practice already has this number live.
    return {
      ok: false as const,
      message: "Numărul este deja activ la alt cabinet.",
    };
  }

  revalidatePath(`/platform/clients/${parsed.data.practiceId}`);
  return { ok: true as const };
}
