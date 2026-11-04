import "server-only";

import type { PatientPortalContext } from "@/lib/db/session";
import { demoOwnerKey, ensureDemoCabinet } from "@/lib/demo/cabinet";
import { isDemo } from "@/lib/demo/mode";
import { DEMO_PATIENT, demoPatientClerkId } from "@/lib/demo/personas";
import { keepDemoTeleconsultOpen } from "@/lib/demo/teleconsult";

// The demo Pacient (#95, #294): on the demo, the portal is always Vlad
// Munteanu's, the seeded patient's Cont de pacient in the visitor's own demo
// cabinet, never the visitor's Clerk account. Only portal pages and actions
// read it, so the cabinet (any persona) and the portal run side by side in
// one browser: the split screen of Configurator demo › Teleconsultația.
// No email or phone in the context: nothing binds by contact, the portal
// reads the links the seed made.
//
// The audit rows of the portal name that seeded account, not the visitor:
// the portal's database policies key on it. Demo database only.

async function visitorCabinet() {
  const owner = await demoOwnerKey();
  return owner ? ensureDemoCabinet(owner) : null;
}

/** The portal context of the demo Pacient; null off the demo or without a demo cabinet. */
export async function demoPatientPortalContext(): Promise<PatientPortalContext | null> {
  if (!isDemo()) return null;
  const cabinet = await visitorCabinet();
  return cabinet ? { clerkUserId: demoPatientClerkId(cabinet.practiceId, DEMO_PATIENT.patientKey) } : null;
}

/**
 * Vlad's Teleconsultație of the day in an open call, as Azi keeps it for the
 * doctor (src/lib/demo/teleconsult.ts): the visitor may start on his side.
 */
export async function keepDemoPatientTeleconsultOpen(now: Date = new Date()): Promise<void> {
  if (!isDemo()) return;
  const cabinet = await visitorCabinet();
  if (!cabinet) return;
  await keepDemoTeleconsultOpen(
    { practiceId: cabinet.practiceId, memberId: cabinet.personas.owner, isAdmin: true, clinicalRole: "physician" },
    now,
  );
}
