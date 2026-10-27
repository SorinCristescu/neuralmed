"use server";

import QRCode from "qrcode";
import { z } from "zod";

import { screenKeyForAppointment } from "@/features/onboarding/server/form-qr";
import { canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// «Arată codul QR» (plan Pas 6), from the appointment dialog, the readiness
// drill-in and the patient profile. Front-desk work, like «Predă tableta».

const schema = z.object({ appointmentId: z.uuid() });

const WHY = {
  gone: "Programarea nu mai este activă.",
  nothing_pending: "Pacientul nu are formulare de completat pentru această programare.",
} as const;

export type FormsQr = { qr: string; url: string; expiresAt: string };

export async function showFormsQr(
  input: z.infer<typeof schema>,
): Promise<{ ok: true; data: FormsQr } | { ok: false; message: string; nothingPending?: true }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return { ok: false, message: "Acces restricționat." };

  const result = await screenKeyForAppointment(ctx, parsed.data.appointmentId);
  if (!result.ok) {
    // Nothing to fill is good news, not a failure (#106): the button says so as a success.
    return { ok: false, message: WHY[result.reason], ...(result.reason === "nothing_pending" ? { nothingPending: true as const } : {}) };
  }
  const qr = await QRCode.toDataURL(result.url, {
    margin: 1,
    width: 320,
    errorCorrectionLevel: "M",
  });
  return { ok: true, data: { qr, url: result.url, expiresAt: result.expiresAt.toISOString() } };
}
