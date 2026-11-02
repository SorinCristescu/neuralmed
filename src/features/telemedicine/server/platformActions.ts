"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { setTeleconsultSpecialtySwitch } from "@/features/telemedicine/server/specialties";
import { decideReport } from "@/features/telemedicine/server/reports";
import { requirePlatformCap } from "@/lib/auth/platform-context";
import { logPlatformAction } from "@/lib/db/audit/log";

// Platformă › Teleconsultații › Specialități (#250). Everyone with the
// capability sees the switches; only superAdmin flips them, because they
// decide what every cabinet may offer.

const schema = z.object({
  code: z.string().min(1).max(64),
  which: z.enum(["enabled", "inPersonFirst"]),
  value: z.boolean(),
});

type Result = { ok: true } | { ok: false; message: string };

export async function setTeleconsultSpecialty(input: z.infer<typeof schema>): Promise<Result> {
  const ctx = await requirePlatformCap("telemedicine");
  if (!ctx.isSuperAdmin) return { ok: false, message: "Doar superAdmin poate schimba specialitățile." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const { code, which, value } = parsed.data;

  const ok = await setTeleconsultSpecialtySwitch(code, which, value, ctx.clerkUserId);
  if (!ok) return { ok: false, message: "Specialitatea nu este în lista HG 1133." };

  // audit.platform_log: resource_id is a uuid and action / resource_type are
  // varchar(40). A specialty is keyed by its code (at most 27 characters), so
  // the code goes in resource_type and the switch with its value in action.
  const field = which === "enabled" ? "enabled" : "in_person_first";
  await logPlatformAction({
    actorClerkId: ctx.clerkUserId,
    action: `tele_spec_${field}=${value}.write`,
    resourceType: `specialty:${code}`,
  });
  revalidatePath("/platform/telemedicine");
  return { ok: true };
}

const decideSchema = z.object({
  appointmentId: z.uuid(),
  decision: z.enum(["held", "not_held"]),
  note: z.string().max(500).optional(),
});

/** The Platform decides a «Nu s-a ținut» (#256, Q-E2). Faza B attaches the refund to «not_held». */
export async function decideTeleconsultReport(input: z.infer<typeof decideSchema>): Promise<Result> {
  const ctx = await requirePlatformCap("telemedicine");
  if (!ctx.isSuperAdmin) return { ok: false, message: "Doar superAdmin decide semnalările." };
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const r = await decideReport(parsed.data.appointmentId, { decision: parsed.data.decision, note: parsed.data.note }, ctx.clerkUserId);
  if (!r.ok) return r;
  await logPlatformAction({
    actorClerkId: ctx.clerkUserId,
    action: `tele_report=${parsed.data.decision}.write`,
    resourceType: "appointment",
    resourceId: parsed.data.appointmentId,
  });
  revalidatePath("/platform/telemedicine");
  return { ok: true };
}
