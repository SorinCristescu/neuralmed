"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { SPECIALTY_VALUES } from "@/features/onboarding/specialties";
import { isValidRoPhone } from "@/features/platform/demoSchema";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Cabinet business profile (non-PHI) shown + edited on the Organizație page.
// The name/logo stay on Clerk (the identity source of truth, edited via the
// org widget); everything else lives on tier1.practices and is admin-gated.

export type CabinetProfile = {
  name: string;
  specialty: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  county: string;
  postalCode: string;
  canManage: boolean;
};

export async function getCabinetProfile(): Promise<
  { ok: true; data: CabinetProfile } | { ok: false; message: string }
> {
  const ctx = await getPracticeContext();
  const p = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
  });
  if (!p) return { ok: false, message: "Cabinetul nu există." };
  return {
    ok: true,
    data: {
      name: p.name,
      specialty: p.specialty,
      phone: p.contactPhone ?? "",
      email: p.contactEmail ?? "",
      city: p.city ?? "",
      address: p.addressLine ?? "",
      county: p.county ?? "",
      postalCode: p.postalCode ?? "",
      canManage: canManage(ctx),
    },
  };
}

const profileSchema = z.object({
  specialty: z.enum(SPECIALTY_VALUES),
  phone: z
    .string()
    .trim()
    .refine(isValidRoPhone, "Număr de telefon invalid (ex.: 0722 123 456)."),
  email: z.email("Adresă de email invalidă.").max(255),
  city: z.string().trim().min(2, "Orașul este obligatoriu.").max(120),
  address: z.string().trim().min(3, "Adresa este obligatorie.").max(255),
  county: z.string().trim().max(120),
  postalCode: z.string().trim().max(20),
});

export async function updateCabinetProfile(
  input: z.infer<typeof profileSchema>,
) {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      message: parsed.error.issues[0]?.message ?? "Date invalide.",
    };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return {
      ok: false as const,
      message: "Doar administratorul poate modifica datele cabinetului.",
    };
  }

  await db1
    .update(practices)
    .set({
      specialty: parsed.data.specialty,
      contactPhone: parsed.data.phone,
      contactEmail: parsed.data.email,
      city: parsed.data.city,
      addressLine: parsed.data.address,
      county: parsed.data.county || null,
      postalCode: parsed.data.postalCode || null,
    })
    .where(eq(practices.id, ctx.practiceId));

  return { ok: true as const };
}
