import "server-only";

import { clerkClient } from "@clerk/nextjs/server";

import { proposeIdentityChangeAsSystem } from "@/features/patients/server/proposals";
import {
  PROFILE_KEY,
  PROPOSED_KEY,
  patientProfileSchema,
  profileFromMetadata,
  profileValues,
  proposedTo,
  type PatientProfile,
  type PatientProfileInput,
} from "@/features/portal/patient-profile";
import { listPortalFamily } from "@/features/portal/server/practices";
import type { PatientPortalContext } from "@/lib/db/session";

// The profile of an account made on neuralmed.io (ticket #85): kept with the
// account (Clerk private metadata, never readable by the browser), and sent
// to each cabinet as a Propunere de modificare once the account is linked to
// that cabinet's Pacient. Each record gets it once; saving the profile again
// sends the changes again, so a correction reaches the cabinets the same way.

/** The account metadata this needs; tests pass their own. */
export type ProfileStore = {
  write: (clerkUserId: string, privateMetadata: Record<string, unknown>) => Promise<void>;
};

export const clerkProfileStore: ProfileStore = {
  async write(clerkUserId, privateMetadata) {
    await (await clerkClient()).users.updateUserMetadata(clerkUserId, { privateMetadata });
  },
};

export type SaveProfileResult = { ok: true; profile: PatientProfile } | { ok: false; error: string };

export async function saveProfile(
  clerkUserId: string,
  input: PatientProfileInput,
  store: ProfileStore = clerkProfileStore,
): Promise<SaveProfileResult> {
  const parsed = patientProfileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Verificați datele." };
  // A new profile goes again to every linked record.
  await store.write(clerkUserId, { [PROFILE_KEY]: parsed.data, [PROPOSED_KEY]: [] });
  return { ok: true, profile: parsed.data };
}

/**
 * Propose the profile to every cabinet of the holder's own records that has
 * not had it yet. A Persoană în grijă is someone else: their records never
 * get the holder's profile. Returns how many proposals were written.
 */
export async function deliverProfile(
  ctx: PatientPortalContext,
  privateMetadata: Record<string, unknown> | null | undefined,
  store: ProfileStore = clerkProfileStore,
): Promise<number> {
  const profile = profileFromMetadata(privateMetadata);
  if (!profile) return 0;
  const done = proposedTo(privateMetadata);
  const pending = (await listPortalFamily(ctx)).filter((p) => p.relation === "self" && !done.includes(p.id));
  if (pending.length === 0) return 0;

  let proposed = 0;
  for (const person of pending) {
    for (const practice of person.practices) {
      const outcome = await proposeIdentityChangeAsSystem(practice.id, person.id, profileValues(profile), "portal_profile");
      if (outcome === "proposed") proposed += 1;
    }
  }
  await store.write(ctx.clerkUserId, { [PROPOSED_KEY]: [...done, ...pending.map((p) => p.id)] });
  return proposed;
}
