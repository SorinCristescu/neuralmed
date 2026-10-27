"use server";

import { currentUser } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { PROFILE_KEY, PROPOSED_KEY, type PatientProfileInput } from "@/features/portal/patient-profile";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { deliverProfile, saveProfile } from "@/features/portal/server/profile";

// «Profilul meu» (ticket #85): the account fills it in once; the cabinets
// receive it as a Propunere de modificare when they link the account.

export async function saveMyProfile(input: PatientProfileInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Sesiunea a expirat. Autentificați-vă din nou." };
  const result = await saveProfile(user.id, input);
  if (!result.ok) return result;
  // The linked records receive it now; the rest when a cabinet links them.
  try {
    const ctx = await portalContextFromClerk();
    if (ctx) await deliverProfile(ctx, { [PROFILE_KEY]: result.profile, [PROPOSED_KEY]: [] });
  } catch (err) {
    console.error("[portal] sending the profile to the cabinets failed:", err instanceof Error ? err.message : err);
  }
  revalidatePath("/portal", "layout");
  return { ok: true };
}
