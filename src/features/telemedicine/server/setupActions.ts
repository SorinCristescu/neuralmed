"use server";

import { z } from "zod";

import {
  disableTelemedicineForContext,
  enableTelemedicineForContext,
  getTelemedicineSetupForContext,
  saveTelemedicineTextsForContext,
  setDoctorTeleconsultForContext,
  setIntervalModalityForContext,
  type SetupResult,
  type TelemedicineSetup,
} from "@/features/telemedicine/server/setup";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Organizație › Telemedicină (#251): the actions behind the tab. Each one
// validates its input, then hands the practice context to setup.ts, which
// checks the admin and scopes every write to the cabinet.

const INVALID: SetupResult = { ok: false, message: "Date invalide." };

/** Whether Organizație shows the tab: admins only, and only while telemedicine is available. */
export async function telemedicineTabAvailable(): Promise<boolean> {
  return telemedicineEnabled() && canManage(await getPracticeContext());
}

/** null when the member is not an admin or telemedicine is off: the tab stays hidden. */
export async function getTelemedicineSetup(): Promise<TelemedicineSetup | null> {
  return getTelemedicineSetupForContext(await getPracticeContext());
}

export async function enableTelemedicine(input: { declared: boolean }): Promise<SetupResult> {
  const parsed = z.object({ declared: z.boolean() }).safeParse(input);
  if (!parsed.success) return INVALID;
  return enableTelemedicineForContext(await getPracticeContext(), parsed.data);
}

export async function disableTelemedicine(): Promise<SetupResult> {
  return disableTelemedicineForContext(await getPracticeContext());
}

export async function setDoctorTeleconsult(input: { memberId: string; picked: boolean }): Promise<SetupResult> {
  const parsed = z.object({ memberId: z.uuid(), picked: z.boolean() }).safeParse(input);
  if (!parsed.success) return INVALID;
  return setDoctorTeleconsultForContext(await getPracticeContext(), parsed.data);
}

export async function setIntervalModality(input: {
  availabilityId: string;
  modality: "office" | "video" | "both";
}): Promise<SetupResult> {
  const parsed = z
    .object({ availabilityId: z.uuid(), modality: z.enum(["office", "video", "both"]) })
    .safeParse(input);
  if (!parsed.success) return INVALID;
  return setIntervalModalityForContext(await getPracticeContext(), parsed.data);
}

export async function saveTelemedicineTexts(input: { contact: string; support: string }): Promise<SetupResult> {
  const parsed = z.object({ contact: z.string().max(1000), support: z.string().max(1000) }).safeParse(input);
  if (!parsed.success) return INVALID;
  return saveTelemedicineTextsForContext(await getPracticeContext(), parsed.data);
}
