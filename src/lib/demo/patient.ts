import "server-only";

import { cookies } from "next/headers";

import type { PatientPortalContext } from "@/lib/db/session";
import { demoOwnerKey, ensureDemoCabinet } from "@/lib/demo/cabinet";
import { isDemo } from "@/lib/demo/mode";
import { DEMO_PATIENT, DEMO_PERSONA_COOKIE, demoPatientClerkId, isDemoPatientKey } from "@/lib/demo/personas";

// The Pacient persona (#95): on the demo, the portal reads the seeded
// patient's Cont de pacient in the visitor's own demo cabinet, never the
// visitor's Clerk account. No email or phone in the context: nothing binds
// by contact, the portal reads the links the seed made.
//
// The audit rows of the portal name that seeded account, not the visitor:
// the portal's database policies key on it. Demo database only.

/** The visitor chose the Pacient in Configurator demo. */
export async function isDemoPatient(): Promise<boolean> {
  if (!isDemo()) return false;
  const jar = await cookies();
  return isDemoPatientKey(jar.get(DEMO_PERSONA_COOKIE)?.value);
}

/** The portal context of the demo Pacient; null off the demo or as a cabinet persona. */
export async function demoPatientPortalContext(): Promise<PatientPortalContext | null> {
  if (!(await isDemoPatient())) return null;
  const owner = await demoOwnerKey();
  if (!owner) return null;
  const { practiceId } = await ensureDemoCabinet(owner);
  return { clerkUserId: demoPatientClerkId(practiceId, DEMO_PATIENT.patientKey) };
}
