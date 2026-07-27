"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { provisionCabinetNumber } from "@/features/reception/server/provisioning";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony } from "@/lib/db/tier1/schema";

// Reception provisioning + go-live (Platform → Clienți → client), brief §9.
//
// superAdmin-only: these switches route a cabinet's live patient traffic.
// Enabling reception for a cabinet whose forwarding was never verified means
// patients reach an assistant nobody tested, so the enable path refuses
// unless a number exists and forwarding is confirmed.

async function requireSuperAdmin(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx && platformCaps(ctx).databases; // superAdmin-only capability
}

const idSchema = z.object({ practiceId: z.uuid() });

/** §9.1–9.2 — buy a RO Voice number and point it at the shared webhook. */
export async function provisionNumber(input: z.infer<typeof idSchema>) {
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };

  const result = await provisionCabinetNumber(parsed.data.practiceId);
  revalidatePath(`/platform/clients/${parsed.data.practiceId}`);
  return result.ok
    ? { ok: true as const, phoneNumber: result.phoneNumber }
    : { ok: false as const, message: result.error };
}

/** §9.5 — record that a real unanswered test call landed on our number. */
export async function setForwardingVerified(
  input: z.infer<typeof idSchema> & { verified: boolean },
) {
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = idSchema.extend({ verified: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };

  await db1
    .update(cabinetTelephony)
    .set({ forwardingVerified: parsed.data.verified, updatedAt: new Date() })
    .where(eq(cabinetTelephony.practiceId, parsed.data.practiceId));
  revalidatePath(`/platform/clients/${parsed.data.practiceId}`);
  return { ok: true as const };
}

/** The master switch: only an enabled cabinet resolves inbound traffic. */
export async function setAiReceptionEnabled(
  input: z.infer<typeof idSchema> & { enabled: boolean },
) {
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = idSchema.extend({ enabled: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };

  const [row] = await db1
    .select({
      number: cabinetTelephony.twilioNumber,
      verified: cabinetTelephony.forwardingVerified,
    })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, parsed.data.practiceId))
    .limit(1);

  if (parsed.data.enabled) {
    if (!row?.number) {
      return { ok: false as const, message: "Cabinetul nu are încă un număr alocat." };
    }
    if (!row.verified) {
      // Going live without a verified forward means patients could reach an
      // assistant on a path nobody has ever exercised.
      return {
        ok: false as const,
        message: "Redirecționarea nu a fost verificată — testați un apel neridicat întâi.",
      };
    }
  }

  await db1
    .update(cabinetTelephony)
    .set({ aiReceptionEnabled: parsed.data.enabled, updatedAt: new Date() })
    .where(eq(cabinetTelephony.practiceId, parsed.data.practiceId));
  revalidatePath(`/platform/clients/${parsed.data.practiceId}`);
  return { ok: true as const };
}
