"use server";

import { z } from "zod";

import { SPECIALTY_VALUES } from "@/features/onboarding/specialties";
import {
  deleteVisitTypeForContext,
  getPricesViewForContext,
  saveVisitTypeForContext,
  setPriceDisclosureForContext,
  setVisitTypeActiveForContext,
} from "@/features/visit-types/server/settings";
import { getPracticeContext } from "@/lib/auth/context";

// Organizație › Prețuri (7.7). Zod here, the rules and the admin check in
// settings.ts.

const invalid = (message = "Date invalide.") => ({
  ok: false as const,
  error: { code: "VALIDATION" as const, message },
});

export async function getPricesView() {
  return getPricesViewForContext(await getPracticeContext());
}

const visitTypeSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Denumirea are cel puțin 2 caractere.").max(120),
  specialty: z.enum(SPECIALTY_VALUES),
  durationMin: z.number().int().min(5, "Durata este între 5 și 240 de minute.").max(240, "Durata este între 5 și 240 de minute."),
  priceCents: z.number().int().min(0).max(10_000_000),
  noteTemplateId: z.uuid().nullable(),
  intakeTemplateId: z.uuid().nullable(),
  onlineBooking: z.boolean(),
  active: z.boolean(),
  modality: z.enum(["office", "video"]).optional(),
});

export async function saveVisitType(input: z.infer<typeof visitTypeSchema>) {
  const parsed = visitTypeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
  return saveVisitTypeForContext(await getPracticeContext(), parsed.data);
}

const activeSchema = z.object({ id: z.uuid(), active: z.boolean() });

export async function setVisitTypeActive(input: z.infer<typeof activeSchema>) {
  const parsed = activeSchema.safeParse(input);
  if (!parsed.success) return invalid();
  return setVisitTypeActiveForContext(await getPracticeContext(), parsed.data);
}

export async function deleteVisitTypeSetting(input: { id: string }) {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return invalid();
  return deleteVisitTypeForContext(await getPracticeContext(), parsed.data);
}

export async function setPriceDisclosure(input: { on: boolean }) {
  const parsed = z.object({ on: z.boolean() }).safeParse(input);
  if (!parsed.success) return invalid();
  return setPriceDisclosureForContext(await getPracticeContext(), parsed.data);
}
